from typing import Any, Dict, List, TypedDict
from langchain_core.messages import BaseMessage


class AgentState(TypedDict):
    messages: List[BaseMessage]
    context: str
    use_rag: bool
    session_id: str
    provider: str
    active_provider: str
    citations: List[Dict[str, Any]]
    rag_retrieval_ms: float
