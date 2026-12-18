import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import pytest
from langchain_core.documents import Document
from langchain_core.messages import AIMessage, HumanMessage

# Ensure server/ is on sys.path and dummy API key exists for module imports
SERVER_DIR = Path(__file__).resolve().parents[1]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))
os.environ.setdefault("GOOGLE_API_KEY", "test-key-for-offline-evals")

from app.agent import nodes  # noqa: E402
from app.api.v1.endpoints.live_chat import execute_voice_rag_tool  # noqa: E402
from app.services.document_parser import chunk_documents_header_aware  # noqa: E402
from app.services.vector_store import format_citations, hybrid_retrieve  # noqa: E402


class _FakeCollection:
    """In-memory stand-in for ChromaDB collection filtered by session_id."""

    def __init__(self, docs: List[Document]):
        self.docs = docs

    def get(self, where: Dict[str, Any], include: List[str] | None = None) -> Dict[str, Any]:
        target_session = where.get("session_id")
        matched = [
            d for d in self.docs if (d.metadata or {}).get("session_id") == target_session
        ]
        return {
            "documents": [d.page_content for d in matched],
            "metadatas": [d.metadata for d in matched],
        }


class _FakeVectorStore:
    """Deterministic in-memory vector store for offline hybrid RAG evaluation."""

    def __init__(self, docs: List[Document]):
        self._docs = docs
        self._collection = _FakeCollection(docs)

    def similarity_search_with_relevance_scores(
        self,
        query: str,
        k: int = 4,
        filter: Dict[str, Any] | None = None,
    ) -> List[Tuple[Document, float]]:
        target_session = (filter or {}).get("session_id")
        q_terms = set(query.lower().split())
        scored: List[Tuple[Document, float]] = []
        for doc in self._docs:
            if target_session and (doc.metadata or {}).get("session_id") != target_session:
                continue
            d_terms = set(doc.page_content.lower().split())
            overlap = len(q_terms & d_terms) / max(len(q_terms), 1)
            scored.append((doc, float(overlap)))
        scored.sort(key=lambda x: x[1], reverse=True)
        return scored[:k]


@pytest.fixture
def sample_store():
    docs = [
        Document(
            page_content="The Q4 latency SLA for the inference gateway is 120ms p95.",
            metadata={"session_id": "sess-a", "source": "architecture.md", "section_header": "SLA Targets", "chunk_index": 0},
        ),
        Document(
            page_content="Redis stores session-scoped chat history with a 24-hour TTL.",
            metadata={"session_id": "sess-a", "source": "architecture.md", "section_header": "Storage", "chunk_index": 1},
        ),
        Document(
            page_content="Camera frames are encoded as JPEG and streamed at 1.5s intervals.",
            metadata={"session_id": "sess-a", "source": "vision.md", "section_header": "Live Vision", "chunk_index": 2},
        ),
        Document(
            page_content="Secret salary budget for 2027 is $9,000,000.",
            metadata={"session_id": "sess-b", "source": "hr_private.pdf", "section_header": "Confidential", "chunk_index": 0},
        ),
    ]
    return _FakeVectorStore(docs)


def test_header_aware_chunking_preserves_sections_and_filename():
    raw_doc = Document(
        page_content=(
            "# Deployment Guide\n"
            "Use Render for FastAPI and Vercel for React.\n\n"
            "## Health Checks\n"
            "Expose /health returning status ok."
        ),
        metadata={"source": "/tmp/uuid123.md"},
    )
    chunks = chunk_documents_header_aware([raw_doc], original_filename="deploy.md")
    assert len(chunks) == 2
    assert chunks[0].metadata["source"] == "deploy.md"
    assert chunks[0].metadata["section_header"] == "Deployment Guide"
    assert chunks[1].metadata["section_header"] == "Health Checks"
    assert chunks[0].metadata["chunk_index"] == 0
    assert chunks[1].metadata["chunk_index"] == 1


def test_hybrid_retrieve_ranks_relevant_chunk_first_and_tracks_ms(sample_store):
    docs, retrieval_ms = hybrid_retrieve(
        session_id="sess-a",
        query="What is the Q4 latency SLA p95?",
        k=2,
        store=sample_store,
    )
    assert len(docs) == 2
    assert "120ms p95" in docs[0].page_content
    assert retrieval_ms >= 0.0


def test_session_isolation_prevents_cross_session_leakage(sample_store):
    docs, _ = hybrid_retrieve(
        session_id="sess-a",
        query="What is the secret salary budget for 2027?",
        k=4,
        store=sample_store,
    )
    assert all(d.metadata.get("session_id") == "sess-a" for d in docs)
    assert not any("9,000,000" in d.page_content for d in docs)


def test_empty_session_returns_no_docs(sample_store):
    docs, retrieval_ms = hybrid_retrieve(
        session_id="sess-nonexistent",
        query="anything",
        k=3,
        store=sample_store,
    )
    assert docs == []
    assert retrieval_ms >= 0.0


def test_format_citations_includes_source_and_section(sample_store):
    docs, _ = hybrid_retrieve("sess-a", "JPEG camera frames", k=1, store=sample_store)
    citations = format_citations(docs)
    assert len(citations) == 1
    assert citations[0]["source"] == "vision.md"
    assert citations[0]["section"] == "Live Vision"
    assert "JPEG" in citations[0]["snippet"]


def test_voice_rag_tool_returns_grounded_context_and_citations(sample_store):
    result = execute_voice_rag_tool("sess-a", "Redis TTL", k=2, store=sample_store)
    assert "24-hour TTL" in result["context"]
    assert len(result["citations"]) >= 1
    assert result["rag_retrieval_ms"] >= 0.0


def test_voice_rag_tool_handles_missing_session():
    result = execute_voice_rag_tool(None, "anything")
    assert "No session ID" in result["context"]
    assert result["citations"] == []


def test_generate_with_context_out_of_scope_refusal(monkeypatch):
    class _FakeLLM:
        def invoke(self, messages):
            prompt_text = str(messages[-1][1])
            if "doesn't seem to contain" in prompt_text or "ONLY" in prompt_text or "only" in prompt_text:
                return AIMessage(content="The provided document doesn't seem to contain that information.")
            return AIMessage(content="Hallucinated answer")

    monkeypatch.setattr(nodes, "_get_gemini_llm", lambda: _FakeLLM())
    state = {
        "messages": [HumanMessage(content="Who won the 1998 World Cup?")],
        "context": "[architecture.md | SLA Targets]\nThe Q4 latency SLA is 120ms p95.",
        "use_rag": True,
        "session_id": "sess-a",
        "citations": [],
        "rag_retrieval_ms": 12.5,
    }
    out = nodes.generate_with_context(state)
    reply = out["messages"][0].content.lower()
    assert "doesn't seem to contain" in reply or "do not contain" in reply


def test_local_provider_resolves_without_google_api_key(monkeypatch):
    monkeypatch.setattr(nodes.settings, "LLM_PROVIDER", "local")
    monkeypatch.setattr(nodes.settings, "GOOGLE_API_KEY", None)
    assert nodes._resolve_provider("auto") == "local"
    assert nodes._resolve_provider("local") == "local"


def test_generate_direct_routes_to_local_ollama(monkeypatch):
    def _fake_ollama(messages):
        return AIMessage(content="Local Ollama response")

    monkeypatch.setattr(nodes, "_invoke_ollama", _fake_ollama)
    state = {
        "messages": [HumanMessage(content="Hello local model")],
        "context": "",
        "use_rag": False,
        "session_id": "sess-local",
        "provider": "local",
        "active_provider": "",
        "citations": [],
        "rag_retrieval_ms": 0.0,
    }
    out = nodes.generate_direct(state)
    assert out["messages"][0].content == "Local Ollama response"
    assert out["active_provider"].startswith("local")


def test_auto_mode_falls_back_to_local_ollama_on_gemini_error(monkeypatch):
    class _FailingGemini:
        def invoke(self, messages):
            raise RuntimeError("429 quota exceeded")

    monkeypatch.setattr(nodes.settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(nodes.settings, "GOOGLE_API_KEY", "fake-key")
    monkeypatch.setattr(nodes, "_get_gemini_llm", lambda: _FailingGemini())
    monkeypatch.setattr(nodes, "_invoke_ollama", lambda msgs: AIMessage(content="Fallback reply"))

    reply, active_provider = nodes._invoke_with_fallback([HumanMessage(content="hi")], "auto")
    assert reply.content == "Fallback reply"
    assert active_provider.startswith("local-fallback")


def test_delete_session_endpoint_clears_session_documents(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.api.v1.endpoints import chat as chat_ep

    monkeypatch.setattr(chat_ep.vector_store, "delete_session_documents", lambda sid: 4)
    client = TestClient(app)
    resp = client.delete("/api/v1/session/sess-clean-1")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "session_id": "sess-clean-1", "deleted_chunks": 4}


def test_chat_endpoint_returns_telemetry_and_friendly_local_error(monkeypatch):
    import httpx
    from fastapi.testclient import TestClient
    from app.main import app
    from app.api.v1.endpoints import chat as chat_ep

    async def _fake_ainvoke(inputs, config=None):
        return {
            "messages": [AIMessage(content="Grounded answer")],
            "citations": [{"id": 1, "source": "doc.md", "section": "Intro", "snippet": "..."}],
            "rag_retrieval_ms": 14.2,
            "active_provider": "gemini",
        }

    monkeypatch.setattr(chat_ep.agent_executer, "ainvoke", _fake_ainvoke)
    client = TestClient(app)
    ok_resp = client.post(
        "/api/v1/chat",
        json={"session_id": "sess-1", "message": "hello", "use_rag": True, "provider": "auto"},
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["response"] == "Grounded answer"
    assert body["telemetry"]["rag_retrieval_ms"] == 14.2
    assert body["telemetry"]["provider"] == "gemini"
    assert len(body["citations"]) == 1

    async def _connect_err(inputs, config=None):
        raise httpx.ConnectError("Connection refused")

    monkeypatch.setattr(chat_ep.agent_executer, "ainvoke", _connect_err)
    err_resp = client.post(
        "/api/v1/chat",
        json={"session_id": "sess-1", "message": "hi", "use_rag": False, "provider": "local"},
    )
    assert err_resp.status_code == 200
    assert "Local Ollama is not running" in err_resp.json()["response"]


