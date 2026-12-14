import time
from fastapi import APIRouter
from langchain_core.messages import HumanMessage
from pydantic import BaseModel

from app.agent.graph import create_agent_graph

agent_executer = create_agent_graph()

router = APIRouter()


class ChatRequest(BaseModel):
    session_id: str
    message: str
    use_rag: bool = False


@router.post("/chat")
async def chat(request: ChatRequest):
    t0 = time.perf_counter()
    config = {"configurable": {"session_id": request.session_id}}
    inputs = {
        "messages": [HumanMessage(content=request.message)],
        "use_rag": request.use_rag,
        "session_id": request.session_id,
        "citations": [],
        "rag_retrieval_ms": 0.0,
    }

    try:
        response_state = await agent_executer.ainvoke(inputs, config=config)
        last_message = response_state["messages"][-1]
        total_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "response": last_message.content,
            "citations": response_state.get("citations", []),
            "telemetry": {
                "rag_retrieval_ms": response_state.get("rag_retrieval_ms", 0.0),
                "total_ms": total_ms,
            },
        }
    except Exception as e:
        import traceback
        traceback.print_exc()
        print(f"Error during agent execution: {e}")
        total_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "response": "Sorry, an error occurred while processing your request.",
            "error": str(e),
            "citations": [],
            "telemetry": {"rag_retrieval_ms": 0.0, "total_ms": total_ms},
        }
