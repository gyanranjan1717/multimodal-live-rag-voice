import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple

import chromadb
from dotenv import load_dotenv
from langchain_chroma import Chroma
from langchain_core.documents import Document
from rank_bm25 import BM25Okapi

from app.core.config import settings

load_dotenv()

CHROMA_PERSIST_DIRECTORY = os.getenv("CHROMA_PERSIST_DIRECTORY", "chroma_db")
persistent_client = chromadb.PersistentClient(path=CHROMA_PERSIST_DIRECTORY)

_stores: Dict[str, Chroma] = {}


def _build_embedding_function(provider: str):
    if provider == "local":
        from langchain_community.embeddings import FastEmbedEmbeddings

        return FastEmbedEmbeddings(model_name=settings.LOCAL_EMBEDDING_MODEL)

    from langchain_google_genai import GoogleGenerativeAIEmbeddings

    return GoogleGenerativeAIEmbeddings(
        model="models/embedding-001",
        task_type="retrieval_document",
        google_api_key=settings.GOOGLE_API_KEY,
    )


def get_vector_store(provider: Optional[str] = None) -> Chroma:
    """Return a lazy-initialized Chroma store scoped to the active embedding provider."""
    active = (provider or settings.LLM_PROVIDER or "gemini").lower()
    if active not in ("local", "gemini"):
        active = "gemini"

    if active not in _stores:
        collection_name = (
            "multimodal_rag_local" if active == "local" else "multimodal_rag_collection"
        )
        _stores[active] = Chroma(
            client=persistent_client,
            collection_name=collection_name,
            embedding_function=_build_embedding_function(active),
        )
    return _stores[active]


def _tokenize(text: str) -> List[str]:
    """Lowercase alphanumeric tokenizer for BM25 lexical matching."""
    return re.findall(r"[a-z0-9]+", text.lower())


def add_documents_to_store(
    documents: List[Document],
    session_id: str,
    provider: Optional[str] = None,
) -> None:
    """Adds a list of LangChain documents to the persistent Chroma vector store."""
    if not documents:
        return

    for doc in documents:
        doc.metadata = {"session_id": session_id, **(doc.metadata or {})}

    get_vector_store(provider).add_documents(documents)


def delete_session_documents(session_id: str) -> int:
    """Delete all stored chunks for a session across all Chroma collections."""
    if not session_id:
        return 0
    deleted = 0
    for col in persistent_client.list_collections():
        try:
            existing = col.get(where={"session_id": session_id}, include=[])
            ids = existing.get("ids") or []
            if ids:
                col.delete(ids=ids)
                deleted += len(ids)
        except Exception:
            pass
    return deleted


def get_retriever(
    session_id: str,
    search_kwargs: Optional[Dict[str, Any]] = None,
    provider: Optional[str] = None,
):
    """Returns a session-filtered Chroma retriever."""
    search_kwargs = search_kwargs or {"k": 4}
    return get_vector_store(provider).as_retriever(
        search_kwargs={
            "k": search_kwargs.get("k", 4),
            "filter": {"session_id": session_id},
        }
    )


def _normalize_scores(scores: List[float]) -> List[float]:
    if not scores:
        return []
    min_s, max_s = min(scores), max(scores)
    if max_s - min_s < 1e-9:
        return [1.0 if s > 0 else 0.0 for s in scores]
    return [(s - min_s) / (max_s - min_s) for s in scores]


def hybrid_retrieve(
    session_id: str,
    query: str,
    k: int = 4,
    alpha: float = 0.6,
    store: Optional[Any] = None,
    provider: Optional[str] = None,
) -> Tuple[List[Document], float]:
    """
    Hybrid top-k retrieval combining ChromaDB dense vector similarity and BM25 lexical search,
    strictly filtered by session_id. Returns (top_k_documents, retrieval_ms).
    """
    t0 = time.perf_counter()
    active_store = store or get_vector_store(provider)

    if not session_id or not query.strip():
        return [], 0.0

    session_docs: List[Document] = []
    try:
        raw = active_store._collection.get(
            where={"session_id": session_id},
            include=["documents", "metadatas"],
        )
        texts = raw.get("documents") or []
        metas = raw.get("metadatas") or [{} for _ in texts]
        for text, meta in zip(texts, metas):
            if text:
                session_docs.append(Document(page_content=text, metadata=meta or {}))
    except Exception:
        session_docs = []

    if not session_docs:
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return [], elapsed_ms

    tokenized_corpus = [_tokenize(d.page_content) for d in session_docs]
    query_tokens = _tokenize(query)
    if query_tokens and any(tokenized_corpus):
        bm25 = BM25Okapi(tokenized_corpus)
        raw_bm25 = list(bm25.get_scores(query_tokens))
    else:
        raw_bm25 = [0.0] * len(session_docs)
    norm_bm25 = _normalize_scores(raw_bm25)

    bm25_by_key: Dict[str, float] = {}
    doc_by_key: Dict[str, Document] = {}
    for doc, score in zip(session_docs, norm_bm25):
        key = f"{doc.metadata.get('chunk_index', '')}::{doc.page_content[:120]}"
        bm25_by_key[key] = score
        doc_by_key[key] = doc

    dense_by_key: Dict[str, float] = {}
    try:
        dense_results = active_store.similarity_search_with_relevance_scores(
            query,
            k=min(max(k * 2, 6), len(session_docs)),
            filter={"session_id": session_id},
        )
        raw_dense = [float(score) for _, score in dense_results]
        norm_dense = _normalize_scores(raw_dense)
        for (doc, _), score in zip(dense_results, norm_dense):
            key = f"{doc.metadata.get('chunk_index', '')}::{doc.page_content[:120]}"
            dense_by_key[key] = score
            doc_by_key.setdefault(key, doc)
    except Exception:
        pass

    scored: List[Tuple[float, Document]] = []
    for key, doc in doc_by_key.items():
        d_score = dense_by_key.get(key, 0.0)
        b_score = bm25_by_key.get(key, 0.0)
        combined = alpha * d_score + (1.0 - alpha) * b_score
        scored.append((combined, doc))

    scored.sort(key=lambda item: item[0], reverse=True)
    top_docs = [doc for _, doc in scored[:k]]

    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return top_docs, elapsed_ms


def format_citations(docs: List[Document]) -> List[Dict[str, Any]]:
    """Format retrieved Document chunks into compact citation objects for the UI."""
    citations: List[Dict[str, Any]] = []
    for idx, doc in enumerate(docs, start=1):
        meta = doc.metadata or {}
        snippet = doc.page_content.strip().replace("\n", " ")
        if len(snippet) > 180:
            snippet = snippet[:177] + "..."
        citations.append(
            {
                "id": idx,
                "source": meta.get("source", "Uploaded document"),
                "section": meta.get("section_header", "General"),
                "chunk_index": meta.get("chunk_index"),
                "snippet": snippet,
            }
        )
    return citations
