import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.v1.endpoints import chat, upload, live_chat

app = FastAPI(
    title="Multimodal Live RAG Voice & Vision API",
    version="1.1.0",
)

default_origins = [
    "http://localhost:5173",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
]
extra_origins = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if o.strip()
]
origins = list(dict.fromkeys(default_origins + extra_origins))

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(chat.router, prefix="/api/v1", tags=["Chat"])
app.include_router(upload.router, prefix="/api/v1", tags=["File Upload"])
app.include_router(live_chat.router, prefix="/ws/v1", tags=["Live Chat"])


@app.get("/", tags=["Root"])
async def read_root():
    return {"message": "Multimodal Live RAG Voice & Vision API is running."}


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "ok"}
