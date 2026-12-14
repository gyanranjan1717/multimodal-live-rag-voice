# Multimodal Live RAG Voice & Vision Assistant

A model-agnostic, full-stack multimodal AI assistant built with **React/TypeScript**, **FastAPI**, **LangGraph**, **ChromaDB + BM25 Hybrid RAG**, supporting **100% Local Open-Source execution** (`Ollama` + `FastEmbed` + `faster-whisper`) as well as **Cloud Mode** (`Gemini Live API`).

## Key Features

- **Dual-Mode Engine (Local Open-Source + Cloud)**:
  - **Local Mode (`LLM_PROVIDER=local`)**: Runs 100% offline with zero cloud API keys using **Ollama** (`qwen2.5:7b`), **FastEmbed** (`BAAI/bge-small-en-v1.5`), **faster-whisper** local STT, and browser `speechSynthesis` TTS.
  - **Cloud Mode (`LLM_PROVIDER=gemini`)**: Uses **Gemini 2.0 Flash** & **Gemini Live API** (`gemini-2.0-flash-exp`) with automatic local fallback in `Auto` mode.
- **Hybrid RAG (Dense + BM25) with Source Citations**: Header-aware document chunking (`.pdf`, `.docx`, `.txt`, `.md`, `.csv`) indexed into session-scoped ChromaDB and ranked via fused dense vector similarity + `rank_bm25` lexical scoring, with cited source snippets rendered in the UI.
- **Dynamic Tool-Triggered Voice RAG**: Exposes a `search_session_documents` function tool in `/ws/v1/live-chat` for top-$k$ hybrid retrieval per spoken turn instead of prompt stuffing.
- **Live Vision & Audio Streaming**: Streams 16 kHz PCM audio (via `AudioWorklet`) alongside live webcam JPEG frames (`{"image_chunk": "<base64-jpeg>"}`) or uploaded images.
- **Latency Telemetry & Offline Evals**: Tracks `rag_retrieval_ms`, `voiceRttMs`, and active `provider` in the header pill, backed by a `pytest` eval suite.

---

## Switching from Gemini to 100% Local Open-Source Mode

### Option 1: Docker Compose (Recommended — 1 Command)
```bash
# 1. Start Ollama, Redis, and FastAPI in local mode
docker compose up --build -d

# 2. Pull the local model once inside the Ollama container
docker compose exec ollama ollama pull qwen2.5:7b

# 3. Start the frontend
cd client && npm install && npm run dev
```

### Option 2: Manual Local Setup (No Docker)
1. Install [Ollama](https://ollama.com/) and pull a model: `ollama pull qwen2.5:7b`
2. In `server/.env`, set:
   ```env
   LLM_PROVIDER=local
   OLLAMA_BASE_URL=http://localhost:11434/v1
   OLLAMA_MODEL=qwen2.5:7b
   LOCAL_EMBEDDING_MODEL=BAAI/bge-small-en-v1.5
   ```
3. Install local deps and start the server:
   ```bash
   cd server
   pip install -r requirements.txt -r requirements-local.txt
   uvicorn app.main:app --reload
   ```
4. In the UI header, select **Local (Ollama)** (or leave on **Auto** when `GOOGLE_API_KEY` is unset).

---

## Run the RAG Eval Suite
```bash
cd server
pytest tests/test_rag_eval.py -v
```

## Cloud Deployment (Vercel + Render Free Tier)
1. **Backend (Render)**: Root Directory `server`, Build `pip install -r requirements.txt`, Start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, Health `/health`.
2. **Frontend (Vercel)**: Root Directory `client`, Env Vars `VITE_API_URL=https://<render-url>/api/v1` and `VITE_WS_URL=wss://<render-url>/ws/v1/live-chat`.

---

## Resume Highlights

**Model-Agnostic Multimodal RAG & Voice Assistant** | [GitHub](https://github.com/gyanranjan1717/multimodal-live-rag-voice) · [Live Demo](https://multimodal-live-rag-voice.vercel.app)  
*React, TypeScript, FastAPI, LangGraph, Ollama, FastEmbed, faster-whisper, ChromaDB, BM25, Docker, Gemini Live API*

- **100% Local Open-Source + Cloud Dual-Mode Engine:** Architected a model-agnostic RAG & voice backend supporting offline execution via **Ollama (`qwen2.5:7b`)**, **FastEmbed (`bge-small-en-v1.5`)**, and **faster-whisper** in Docker Compose, alongside a cloud demo mode with automatic provider fallback.
- **Hybrid RAG & Dynamic Voice Tooling:** Built header-aware document chunking and session-isolated hybrid retrieval (`ChromaDB` dense + `rank_bm25` lexical), replacing prompt stuffing with per-turn tool-triggered retrieval (`search_session_documents`) and inline UI source citations.
- **Real-Time Voice & Vision Streaming:** Engineered bidirectional WebSocket streaming of 16 kHz PCM audio (`AudioWorklet`) and live webcam JPEG frames (`640×480`), with RAG retrieval and voice round-trip latency telemetry in the UI.
- **Automated Evals & Deployment:** Authored a 10-test `pytest` evaluation suite covering hybrid ranking, session isolation, out-of-scope refusal, and offline local provider routing; deployed to Vercel + Render.
