import asyncio
import base64
import json
from typing import Any, Dict, Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types
from google.genai.types import (
    Blob,
    LiveConnectConfig,
    PrebuiltVoiceConfig,
    SpeechConfig,
    VoiceConfig,
)

from app.core.config import settings
from app.services import vector_store

router = APIRouter()

client = genai.Client(api_key=settings.GOOGLE_API_KEY)
MODEL = "gemini-2.0-flash-exp"

_SEARCH_DOCS_TOOL = types.Tool(
    function_declarations=[
        types.FunctionDeclaration(
            name="search_session_documents",
            description=(
                "Search the user's uploaded documents for this session using hybrid "
                "dense + keyword retrieval. Call this whenever the user asks about "
                "uploaded files or session documents."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "query": types.Schema(
                        type=types.Type.STRING,
                        description="Concise search query capturing the user's question.",
                    )
                },
                required=["query"],
            ),
        )
    ]
)


def execute_voice_rag_tool(
    session_id: Optional[str],
    query: str,
    k: int = 4,
    store: Optional[Any] = None,
) -> Dict[str, Any]:
    """Run top-k hybrid retrieval for a voice turn and return context, citations, and latency."""
    if not session_id:
        return {
            "context": "No session ID was provided.",
            "citations": [],
            "rag_retrieval_ms": 0.0,
        }

    docs, retrieval_ms = vector_store.hybrid_retrieve(
        session_id=session_id,
        query=query,
        k=k,
        store=store,
    )
    if not docs:
        return {
            "context": "No matching information found in the uploaded documents for this session.",
            "citations": [],
            "rag_retrieval_ms": retrieval_ms,
        }

    citations = vector_store.format_citations(docs)
    context = "\n\n---\n\n".join(
        f"[{c['source']} | {c['section']}]\n{doc.page_content}"
        for c, doc in zip(citations, docs)
    )
    return {
        "context": context,
        "citations": citations,
        "rag_retrieval_ms": retrieval_ms,
    }


@router.websocket("/live-chat")
async def live_chat(websocket: WebSocket):
    await websocket.accept()

    try:
        initial_config_raw = await websocket.receive_text()
        initial_config = json.loads(initial_config_raw).get("config", {})

        is_rag_enabled = initial_config.get("isRagEnabled", False)
        session_id = initial_config.get("sessionId")

        if is_rag_enabled:
            system_prompt = (
                "You are an intelligent multimodal voice and vision assistant. "
                "When the user asks anything about their uploaded documents, you MUST call "
                "`search_session_documents` with a concise query first, and answer ONLY "
                "using the returned passages. If the tool returns no relevant passages, "
                "say: 'The provided documents do not contain that information.' "
                "You can also see live camera or uploaded image frames sent by the user."
            )
            tools = [_SEARCH_DOCS_TOOL]
        else:
            system_prompt = (
                "You are a friendly and helpful multimodal voice and vision assistant. "
                "You can hear the user and see live camera or uploaded image frames they share. "
                "Keep your responses concise and conversational."
            )
            tools = None

        config_kwargs: Dict[str, Any] = {
            "response_modalities": ["AUDIO"],
            "speech_config": SpeechConfig(
                voice_config=VoiceConfig(
                    prebuilt_voice_config=PrebuiltVoiceConfig(voice_name="Puck")
                )
            ),
            "system_instruction": system_prompt,
        }
        if tools:
            config_kwargs["tools"] = tools

        config = LiveConnectConfig(**config_kwargs)

        async with client.aio.live.connect(model=MODEL, config=config) as session:
            async def browser_to_gemini():
                while True:
                    try:
                        message = await websocket.receive_text()
                        data = json.loads(message)

                        if "audio_chunk" in data:
                            pcm_data = base64.b64decode(data["audio_chunk"])
                            await session.send_realtime_input(
                                audio=Blob(data=pcm_data, mime_type="audio/pcm;rate=16000")
                            )
                        elif "image_chunk" in data:
                            raw_b64 = data["image_chunk"]
                            if "," in raw_b64:
                                raw_b64 = raw_b64.split(",", 1)[1]
                            jpeg_bytes = base64.b64decode(raw_b64)
                            await session.send_realtime_input(
                                video=Blob(data=jpeg_bytes, mime_type="image/jpeg")
                            )
                    except WebSocketDisconnect:
                        break
                    except Exception as e:
                        print(f"Error in browser_to_gemini: {e}")
                        break

            async def gemini_to_browser():
                while True:
                    try:
                        async for response in session.receive():
                            if response.tool_call and response.tool_call.function_calls:
                                fn_responses = []
                                for fn_call in response.tool_call.function_calls:
                                    if fn_call.name == "search_session_documents":
                                        query = (fn_call.args or {}).get("query", "")
                                        result = execute_voice_rag_tool(session_id, query)
                                        await websocket.send_text(
                                            json.dumps(
                                                {
                                                    "citations": result["citations"],
                                                    "telemetry": {
                                                        "rag_retrieval_ms": result[
                                                            "rag_retrieval_ms"
                                                        ]
                                                    },
                                                }
                                            )
                                        )
                                        fn_responses.append(
                                            types.FunctionResponse(
                                                id=fn_call.id,
                                                name=fn_call.name,
                                                response={"result": result["context"]},
                                            )
                                        )
                                if fn_responses:
                                    await session.send_tool_response(
                                        function_responses=fn_responses
                                    )

                            if response.server_content and response.server_content.model_turn:
                                for part in response.server_content.model_turn.parts:
                                    if part.inline_data:
                                        audio_data = part.inline_data.data
                                        base64_audio = base64.b64encode(audio_data).decode(
                                            "utf-8"
                                        )
                                        await websocket.send_text(
                                            json.dumps({"audio_chunk": base64_audio})
                                        )
                    except Exception as e:
                        print(f"Error in gemini_to_browser: {e}")
                        break

            await asyncio.gather(browser_to_gemini(), gemini_to_browser())

    except WebSocketDisconnect:
        print("WebSocket connection closed by client.")
    except Exception as e:
        print(f"An error occurred in live_chat: {e}")
    finally:
        print("Live chat session ended.")
