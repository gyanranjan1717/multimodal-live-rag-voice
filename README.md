# Multimodal Live RAG Voice & Vision Assistant

A full-stack multimodal AI assistant built with **React/TypeScript**, **FastAPI**, **LangGraph**, **ChromaDB + BM25 Hybrid RAG**, and the **Google Gemini Live API** for real-time bidirectional voice and camera/image streaming.

## Key Features

- **Hybrid RAG (Dense + BM25) with Source Citations**: Header-aware document chunking (`.pdf`, `.docx`, `.txt`, `.md`, `.csv`) indexed into session-scoped ChromaDB and ranked via fused dense vector similarity + `rank_bm25` lexical scoring, with cited source snippets rendered in the UI.
- **Dynamic Tool-Triggered Voice RAG**: Instead of stuffing all document chunks into the Gemini Live system prompt, the voice session exposes a `search_session_documents` function tool that executes top-$k$ hybrid retrieval per turn and streams cited sources back to the client.
- **Live Vision & Audio Streaming**: Streams 16 kHz PCM audio (via an `AudioWorklet`) alongside live webcam JPEG frames (`{"image_chunk": "<base64-jpeg>"}`) or uploaded images directly into the Gemini Live session.
- **Latency Telemetry**: Tracks RAG retrieval latency (`rag_retrieval_ms`) and voice round-trip latency (`voiceRttMs`) and surfaces them in a live status pill in the chat header.
- **Offline Evaluation Suite**: `pytest` suite covering header-aware chunking, hybrid retrieval ranking, session isolation, citation formatting, voice RAG tool execution, and out-of-scope refusal.

## Architecture

- **Frontend (`/client`)**: React 19, Vite, TypeScript, Tailwind CSS, shadcn/ui, Axios, Web Audio API (`AudioWorklet`), and WebSockets.
- **Backend (`/server`)**: FastAPI, LangGraph (`StateGraph`), Google Gemini (`google-genai` Live API & `langchain-google-genai`), ChromaDB, `rank_bm25`, and Redis.

## Local Setup

### 1. Backend (`/server`)
```bash
cd server
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Add your GOOGLE_API_KEY and REDIS_URL in server/.env
uvicorn app.main:app --reload
```

### 2. Frontend (`/client`)
```bash
cd client
npm install
cp .env.example .env
npm run dev
```

### 3. Run the RAG Eval Suite
```bash
cd server
pytest tests/test_rag_eval.py -v
```

## Deployment (Vercel + Render)

1. **Backend (Render)**:
   - Use the included `render.yaml` Blueprint (or create a Web Service with Root Directory `server`, Build `pip install -r requirements.txt`, Start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`).
   - Set `GOOGLE_API_KEY`, `REDIS_URL`, and `ALLOWED_ORIGINS` (your Vercel URL).
2. **Frontend (Vercel)**:
   - Import the repo with Root Directory `client` (`vercel.json` handles SPA routing).
   - Set environment variables:
     - `VITE_API_URL=https://<your-render-service>.onrender.com/api/v1`
     - `VITE_WS_URL=wss://<your-render-service>.onrender.com/ws/v1/live-chat`
