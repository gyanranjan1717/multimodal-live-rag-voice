import asyncio
import base64
import io
import json
import wave
from typing import Any, Dict, List, Optional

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

from app.agent.nodes import _invoke_ollama
from app.core.config import settings
from app.services import vector_store

router = APIRouter()

_genai_client: Optional[genai.Client] = None
_whisper_model: Any = None


def _get_genai_client() -> genai.Client:
    global _genai_client
    if _genai_client is None:
        if not settings.GOOGLE_API_KEY:
            raise RuntimeError("GOOGLE_API_KEY is not configured for Gemini Live.")
        _genai_client = genai.Client(api_key=settings.GOOGLE_API_KEY)
    return _genai_client


def _transcribe_pcm_local(pcm_bytes: bytes) -> str:
    """Transcribe 16kHz 16-bit mono PCM locally using faster-whisper."""
    global _whisper_model
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise RuntimeError(
            "Local voice mode requires `faster-whisper` installed on the server."
        ) from exc

    if _whisper_model is None:
        _whisper_model = WhisperModel(
            settings.LOCAL_WHISPER_MODEL, device="cpu", compute_type="int8"
        )

    wav_buf = io.BytesIO()
    with wave.open(wav_buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(pcm_bytes)
    wav_buf.seek(0)

    segments, _ = _whisper_model.transcribe(wav_buf, beam_size=1)
    return " ".join(seg.text.strip() for seg in segments).strip()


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
    provider: Optional[str] = None,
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
        provider=provider,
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


async def _run_local_voice_loop(
    websocket: WebSocket,
    session_id: Optional[str],
    is_rag_enabled: bool,
) -> None:
    """100% local voice loop: PCM -> faster-whisper -> Hybrid RAG -> Ollama -> browser TTS."""
    pcm_buffer = bytearray()

    while True:
        try:
            raw_msg = await websocket.receive_text()
            data = json.loads(raw_msg)

            if "audio_chunk" in data:
                pcm_buffer.extend(base64.b64decode(data["audio_chunk"]))
            elif data.get("audio_end"):
                if not pcm_buffer:
                    continue
                audio_bytes = bytes(pcm_buffer)
                pcm_buffer.clear()

                transcript = await asyncio.to_thread(_transcribe_pcm_local, audio_bytes)
                if not transcript:
                    await websocket.send_text(
                        json.dumps({"assistant_text": "I couldn't catch that. Please try again."})
                    )
                    continue

                citations: List[Dict[str, Any]] = []
                rag_ms = 0.0
                if is_rag_enabled:
                    rag_res = execute_voice_rag_tool(
                        session_id, transcript, provider="local"
                    )
                    citations = rag_res["citations"]
                    rag_ms = rag_res["rag_retrieval_ms"]
                    prompt = (
                        "Answer concisely using ONLY these document snippets. "
                        "If missing, say 'The provided documents do not contain that information.'\n\n"
                        f"SNIPPETS:\n{rag_res['context']}\n\nQUESTION: {transcript}"
                    )
                else:
                    prompt = f"Answer concisely and conversationally: {transcript}"

                reply = await asyncio.to_thread(_invoke_ollama, [("user", prompt)])
                await websocket.send_text(
                    json.dumps(
                        {
                            "transcript": transcript,
                            "assistant_text": reply.content,
                            "citations": citations,
                            "telemetry": {
                                "rag_retrieval_ms": rag_ms,
                                "provider": f"local ({settings.OLLAMA_MODEL})",
                            },
                        }
                    )
                )
        except WebSocketDisconnect:
            break
        except Exception as e:
            err_str = str(e)
            if "faster-whisper" in err_str or "11434" in err_str or "Connect" in type(e).__name__:
                err_str = (
                    "Local voice mode (Ollama + faster-whisper) is not running on this cloud server. "
                    "Run `docker compose up` locally for offline mode, or switch to Auto / Gemini."
                )
            await websocket.send_text(json.dumps({"error": err_str}))
            break


@router.websocket("/live-chat")
async def live_chat(websocket: WebSocket):
    await websocket.accept()

    try:
        initial_config_raw = await websocket.receive_text()
        initial_config = json.loads(initial_config_raw).get("config", {})

        is_rag_enabled = initial_config.get("isRagEnabled", False)
        session_id = initial_config.get("sessionId")
        requested_engine = (initial_config.get("voiceEngine") or "auto").lower()

        use_local = (
            requested_engine == "local"
            or (
                requested_engine == "auto"
                and (settings.LLM_PROVIDER.lower() == "local" or not settings.GOOGLE_API_KEY)
            )
        )

        if use_local:
            await _run_local_voice_loop(websocket, session_id, is_rag_enabled)
            return

        client = _get_genai_client()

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
            "thinking_config": types.ThinkingConfig(thinking_level="MINIMAL"),
            "system_instruction": system_prompt,
        }
        if tools:
            config_kwargs["tools"] = tools

        config = LiveConnectConfig(**config_kwargs)

        live_model = settings.GEMINI_LIVE_MODEL or "gemini-4-live"
        async with client.aio.live.connect(model=live_model, config=config) as session:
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
        print("WebSocket connection closed by client.", flush=True)
    except Exception as e:
        print(f"An error occurred in live_chat: {e}", flush=True)
        try:
            await websocket.send_text(json.dumps({"error": str(e)}))
        except Exception:
            pass
    finally:
        print("Live chat session ended.", flush=True)
