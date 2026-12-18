import time
from fastapi import APIRouter
from langchain_core.messages import HumanMessage
from pydantic import BaseModel

from app.agent.graph import create_agent_graph
from app.services import vector_store

agent_executer = create_agent_graph()

router = APIRouter()


class ChatRequest(BaseModel):
    session_id: str
    message: str
    use_rag: bool = False
    provider: str = "auto"  # "auto" | "gemini" | "local"


def _extract_text_content(content: object) -> str:
    """Normalize string or multimodal/thinking content-block lists into plain text."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and "text" in item:
                parts.append(str(item["text"]))
        return "\n".join(p for p in parts if p)
    return str(content) if content is not None else ""


@router.post("/chat")
async def chat(request: ChatRequest):
    t0 = time.perf_counter()
    config = {"configurable": {"session_id": request.session_id}}
    inputs = {
        "messages": [HumanMessage(content=request.message)],
        "use_rag": request.use_rag,
        "session_id": request.session_id,
        "provider": request.provider,
        "active_provider": request.provider,
        "citations": [],
        "rag_retrieval_ms": 0.0,
    }

    try:
        response_state = await agent_executer.ainvoke(inputs, config=config)
        last_message = response_state["messages"][-1]
        total_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "response": _extract_text_content(last_message.content),
            "citations": response_state.get("citations", []),
            "telemetry": {
                "rag_retrieval_ms": response_state.get("rag_retrieval_ms", 0.0),
                "total_ms": total_ms,
                "provider": response_state.get("active_provider", request.provider),
            },
        }
    except Exception as e:
        import httpx
        import traceback

        traceback.print_exc()
        total_ms = round((time.perf_counter() - t0) * 1000, 2)
        if request.provider == "local" or isinstance(e, httpx.ConnectError):
            friendly = (
                "Local Ollama is not running on this server (http://localhost:11434). "
                "Run `docker compose up` locally for 100% offline mode, or switch the "
                "provider selector to Auto / Gemini for the live cloud demo."
            )
        else:
            friendly = "Sorry, an error occurred while processing your request."
        return {
            "response": friendly,
            "error": str(e),
            "citations": [],
            "telemetry": {
                "rag_retrieval_ms": 0.0,
                "total_ms": total_ms,
                "provider": request.provider,
            },
        }


@router.delete("/session/{session_id}")
async def delete_session(session_id: str):
    """Delete all stored RAG document chunks for the given session."""
    deleted_chunks = vector_store.delete_session_documents(session_id)
    return {
        "status": "ok",
        "session_id": session_id,
        "deleted_chunks": deleted_chunks,
    }
