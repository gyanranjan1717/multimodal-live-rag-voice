from typing import Any, Dict, List, Tuple

import httpx
from langchain_core.messages import AIMessage, BaseMessage

from app.agent.state import AgentState
from app.core.config import settings
from app.services import vector_store

_gemini_llm = None


def _get_gemini_llm():
    global _gemini_llm
    if _gemini_llm is None:
        from langchain_google_genai import ChatGoogleGenerativeAI

        _gemini_llm = ChatGoogleGenerativeAI(
            model=settings.GEMINI_MODEL or "gemini-3.8-flash",
            temperature=0,
            thinking_budget=0,
            google_api_key=settings.GOOGLE_API_KEY,
        )
    return _gemini_llm


def _invoke_ollama(messages: List[Any]) -> AIMessage:
    """Invoke a local Ollama model via its OpenAI-compatible /chat/completions API."""
    formatted = []
    for msg in messages:
        if isinstance(msg, tuple):
            role, content = msg[0], msg[1]
        elif isinstance(msg, BaseMessage):
            role = "assistant" if msg.type == "ai" else "user"
            content = msg.content
        else:
            role, content = "user", str(msg)
        formatted.append({"role": role, "content": content})

    url = f"{settings.OLLAMA_BASE_URL.rstrip('/')}/chat/completions"
    resp = httpx.post(
        url,
        json={"model": settings.OLLAMA_MODEL, "messages": formatted, "temperature": 0},
        timeout=60.0,
    )
    resp.raise_for_status()
    data = resp.json()
    text = data["choices"][0]["message"]["content"]
    return AIMessage(content=text)


def _resolve_provider(requested: str | None) -> str:
    req = (requested or "auto").lower()
    if req in ("local", "gemini"):
        return req
    if settings.LLM_PROVIDER.lower() == "local" or not settings.GOOGLE_API_KEY:
        return "local"
    return "gemini"


def _invoke_with_fallback(messages: List[Any], requested_provider: str | None) -> Tuple[AIMessage, str]:
    target = _resolve_provider(requested_provider)
    if target == "local":
        return _invoke_ollama(messages), f"local ({settings.OLLAMA_MODEL})"

    try:
        return _get_gemini_llm().invoke(messages), "gemini"
    except Exception as gemini_err:
        if (requested_provider or "auto").lower() == "auto":
            try:
                return _invoke_ollama(messages), f"local-fallback ({settings.OLLAMA_MODEL})"
            except Exception:
                pass
        raise gemini_err


def check_for_rag(state: AgentState) -> str:
    """Route to hybrid RAG retrieval or direct generation based on use_rag."""
    if state.get("use_rag", False):
        return "rag_retrieval"
    return "generate_direct"


def retrieve_from_rag(state: AgentState) -> Dict[str, Any]:
    """Retrieve top-k chunks using ChromaDB dense + BM25 hybrid search."""
    user_query = str(state["messages"][-1].content)
    session_id = state.get("session_id")
    provider = _resolve_provider(state.get("provider"))

    if not session_id:
        return {
            "context": "Error: No session ID provided for document retrieval.",
            "citations": [],
            "rag_retrieval_ms": 0.0,
        }

    retrieved_docs, retrieval_ms = vector_store.hybrid_retrieve(
        session_id=session_id,
        query=user_query,
        k=4,
        provider=provider,
    )
    citations = vector_store.format_citations(retrieved_docs)
    context = "\n\n".join(
        f"[{c['source']} | {c['section']}]\n{doc.page_content}"
        for c, doc in zip(citations, retrieved_docs)
    )

    return {
        "context": context,
        "citations": citations,
        "rag_retrieval_ms": retrieval_ms,
    }


def generate_with_context(state: AgentState) -> Dict[str, Any]:
    """Generate a grounded response using retrieved document snippets."""
    user_query = str(state["messages"][-1].content)
    context = state.get("context", "")

    prompt = f"""You are an intelligent assistant. Use the following document snippets as your primary source of knowledge to answer the user's question. The snippets are from a document the user uploaded.

    If the user's question is general, like "what is this document about?" or "summarize this file", provide a concise summary of the provided context.

    If the user asks a specific question, answer it directly using only the information in the snippets.

    If the snippets do not contain the answer to a specific question, state that the provided document doesn't seem to contain that information.

    DOCUMENT SNIPPETS:
    ---
    {context}
    ---

    USER'S QUESTION:
    "{user_query}"
    """

    messages_for_llm = state["messages"][:-1] + [("user", prompt)]
    response, active_provider = _invoke_with_fallback(
        messages_for_llm, state.get("provider")
    )
    return {"messages": [response], "active_provider": active_provider}


def generate_direct(state: AgentState) -> Dict[str, Any]:
    """Generate a direct response without RAG context."""
    response, active_provider = _invoke_with_fallback(
        state["messages"], state.get("provider")
    )
    return {"messages": [response], "active_provider": active_provider}


def agent_entry(state: AgentState) -> Dict[str, Any]:
    """Entry node for the LangGraph state machine."""
    return {}
