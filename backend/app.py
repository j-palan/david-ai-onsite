import json
import logging
import threading
import time
from contextlib import asynccontextmanager
from itertools import zip_longest
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from qdrant_client import QdrantClient

from backend.config import COLLECTION, DATA, ROOT
from backend.embeddings import Encoders
from backend.search import Search

log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(app):
    app.state.ready = False
    app.state.error = None
    app.state.lock = threading.Lock()
    app.state.client = None
    app.state.clips = {}
    try:
        clips = json.loads((DATA / "manifest.json").read_text())
        app.state.clips = {clip["id"]: clip for clip in clips}
        index = json.loads((DATA / "index.json").read_text())
        client = QdrantClient(path=str(DATA / "qdrant"), force_disable_check_same_thread=True)
        app.state.client = client
        if client.count(COLLECTION).count != len(clips) or index["count"] != len(clips):
            raise RuntimeError("Index and manifest differ. Re-run ingestion.")
        app.state.index = index
    except Exception:
        app.state.error = "Index unavailable. Run make data and make ingest, then restart make api."
        log.exception("Dataset initialization failed")

    def warm():
        try:
            encoders = Encoders()
            if encoders.revisions() != app.state.index["revisions"]:
                raise RuntimeError("Model revisions changed. Rebuild the index.")
            encoders.query("warmup", "audio")
            encoders.query("warmup", "transcript")
            app.state.search = Search(app.state.client, encoders)
            app.state.ready = True
        except Exception:
            app.state.error = "Search models could not load. Check the server logs and rebuild the index."
            log.exception("Model initialization failed")

    thread = None
    if not app.state.error:
        thread = threading.Thread(target=warm, daemon=True)
        thread.start()
    yield
    if thread:
        thread.join()
    if app.state.client:
        app.state.client.close()


app = FastAPI(title="Resonance", lifespan=lifespan)


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    mode: Literal["combined", "transcript", "audio"] = "combined"
    kind: Literal["speech", "sound"] | None = None
    limit: int = Field(default=20, ge=1, le=50)
    strategy: Literal["relative", "rrf"] = "relative"

    @field_validator("query")
    @classmethod
    def not_blank(cls, value):
        if not value.strip():
            raise ValueError("Enter a search query")
        return value.strip()


@app.get("/api/health")
def health():
    return {
        "ready": app.state.ready,
        "error": app.state.error,
        "clips": len(app.state.clips),
        "models": getattr(app.state, "index", {}).get("revisions"),
    }


@app.get("/api/clips")
def clips(kind: Literal["speech", "sound"] | None = None):
    results = list(app.state.clips.values())
    if not kind:
        speech = [clip for clip in results if clip["kind"] == "speech"]
        sounds = [clip for clip in results if clip["kind"] == "sound"]
        results = [clip for pair in zip_longest(speech, sounds) for clip in pair if clip]
    return {"results": [clip for clip in results if not kind or clip["kind"] == kind]}


def require_search():
    if not app.state.ready:
        raise HTTPException(503, app.state.error or "Search models are warming up. Try again shortly.")


@app.post("/api/search")
def search(request: SearchRequest):
    require_search()
    started = time.perf_counter()
    with app.state.lock:
        results = app.state.search.run(
            request.query, request.mode, request.kind, request.limit, request.strategy
        )
    elapsed = round((time.perf_counter() - started) * 1000)
    log.info("search mode=%s results=%d duration_ms=%d", request.mode, len(results), elapsed)
    return {"results": results, "elapsed_ms": elapsed}


@app.get("/api/clips/{clip_id}/similar")
def similar(
    clip_id: str, kind: Literal["speech", "sound"] | None = None, limit: int = Query(default=20, ge=1, le=50)
):
    require_search()
    if clip_id not in app.state.clips:
        raise HTTPException(404, "Clip not found")
    started = time.perf_counter()
    with app.state.lock:
        results = app.state.search.similar(clip_id, kind, limit)
    return {"results": results, "elapsed_ms": round((time.perf_counter() - started) * 1000)}


@app.get("/api/clips/{clip_id}/audio")
def audio(clip_id: str):
    clip = app.state.clips.get(clip_id)
    if clip is None:
        raise HTTPException(404, "Clip not found")
    return FileResponse(DATA / "audio" / Path(clip["file"]).name)


if (ROOT / "dist").exists():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="frontend")
