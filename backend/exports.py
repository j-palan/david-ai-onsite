"""Portable manifests and original or explicitly transformed audio bundles."""

import csv
import hashlib
import io
import json
import math
import re
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

import soundfile as sf
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from scipy.signal import resample_poly
from starlette.background import BackgroundTask

from backend.audio import properties
from backend.config import DATA
from backend.metadata import Filters, summarize

router = APIRouter()


class Snapshot(BaseModel):
    query: str | None = Field(default=None, max_length=500)
    mode: Literal["combined", "transcript", "audio"] = "combined"
    similar_to: str | None = None
    filters: Filters = Field(default_factory=Filters)


class ExportRequest(BaseModel):
    clip_ids: list[str] = Field(min_length=1, max_length=2000)
    name: str = Field(default="dataset", min_length=1, max_length=80)
    format: Literal["jsonl", "csv", "zip"] = "jsonl"
    sample_rate: Literal[16000, 44100, 48000] | None = None
    mono: bool = False
    duration: float | None = Field(default=None, gt=0, le=60, allow_inf_nan=False)
    assign_splits: bool = False
    seed: str = Field(default="resonance-v1", max_length=100)
    snapshot: Snapshot = Field(default_factory=Snapshot)

    @field_validator("clip_ids")
    @classmethod
    def unique_ids(cls, value):
        if len(value) != len(set(value)):
            raise ValueError("Clip IDs must be unique")
        return value

    @model_validator(mode="after")
    def transforms_require_audio(self):
        if self.format != "zip" and (self.sample_rate or self.mono or self.duration):
            raise ValueError("Audio transformations require a ZIP export")
        return self


def grouped_split(group, seed):
    bucket = int(hashlib.sha256(f"{seed}:{group}".encode()).hexdigest(), 16) % 100
    return "train" if bucket < 80 else "validation" if bucket < 90 else "test"


def prepare(clip, options, audio_dir):
    original = audio_dir / Path(clip["file"]).name
    original_bytes = original.read_bytes()
    if hashlib.sha256(original_bytes).hexdigest() != clip["content_hash"]:
        raise ValueError(f"Audio checksum mismatch: {clip['id']}")
    row = {key: value for key, value in clip.items() if key not in ["peaks", "matches", "score"]}
    row.update(
        {
            "source_file": clip["file"],
            "source_content_hash": clip["content_hash"],
            "source_sample_rate": clip["sample_rate"],
            "source_channels": clip["channels"],
            "source_quality": {
                key: clip[key] for key in ["silence_ratio", "clipping_ratio", "quality_method"]
            },
            "annotation_scope": "source_recording",
            "split": grouped_split(clip["split_group"], options.seed) if options.assign_splits else None,
        }
    )
    content = original_bytes
    if options.duration or options.sample_rate or options.mono:
        audio, sr = sf.read(io.BytesIO(original_bytes), dtype="float32", always_2d=True)
        if options.mono:
            audio = audio.mean(axis=1, keepdims=True)
        if options.sample_rate and options.sample_rate != sr:
            divisor = math.gcd(sr, options.sample_rate)
            audio = resample_poly(audio, options.sample_rate // divisor, sr // divisor, axis=0)
            sr = options.sample_rate
        if options.duration:
            frames = round(options.duration * sr)
            if len(audio) < frames:
                raise ValueError(
                    f"{clip['id']} is shorter than {options.duration}s; padding is not automatic"
                )
            audio = audio[:frames]
        buffer = io.BytesIO()
        sf.write(buffer, audio, sr, format="WAV", subtype="PCM_16")
        content = buffer.getvalue()
        # Measure the exported waveform, including its actual PCM quantization.
        output, sr = sf.read(io.BytesIO(content), dtype="float32", always_2d=True)
        row.update(properties(output, sr))
        row.update(
            {
                "file": f"{clip['id']}.wav",
                "encoding": "PCM_16",
                "content_hash": hashlib.sha256(content).hexdigest(),
                "segment_end": row["segment_start"] + len(output) / sr,
            }
        )
        if options.duration and len(output) / sr < clip["duration"] - 1 / sr:
            row["source_transcript"] = row["transcript"]
            row["transcript"] = None
            row["transcript_source"] = None
            row["transcript_alignment"] = (
                "Full-source transcript retained; no time-aligned transcript for crop"
            )
    row["audio_path"] = f"audio/{row['file']}"
    row["original_audio_url"] = f"/api/clips/{clip['id']}/audio"
    return row, content


@router.post("/api/exports")
def export(options: ExportRequest, request: Request):
    missing = set(options.clip_ids) - request.app.state.clips.keys()
    if missing:
        raise HTTPException(422, f"Unknown clip IDs: {', '.join(sorted(missing))}")
    clips = [request.app.state.clips[key] for key in options.clip_ids]
    if options.duration and any(clip["duration"] < options.duration for clip in clips):
        raise HTTPException(
            422,
            "Some selected clips are shorter than the requested duration. Filter by minimum duration first.",
        )
    size = sum((DATA / "audio" / clip["file"]).stat().st_size for clip in clips)
    if size > 500 * 1024 * 1024:
        raise HTTPException(413, "Select less than 500 MB of source audio per export")
    try:
        prepared = [prepare(clip, options, DATA / "audio") for clip in clips]
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    rows = [row for row, _ in prepared]
    snapshot = {
        "schema_version": 1,
        "created_at": datetime.now(UTC).isoformat(),
        "name": options.name,
        "selection": options.snapshot.model_dump(),
        "clip_ids": options.clip_ids,
        "models": getattr(request.app.state, "index", {}),
        "transform": options.model_dump(exclude={"clip_ids", "snapshot", "name", "format"}),
        "summary": summarize(rows),
        "content_fingerprint": hashlib.sha256(
            json.dumps([(row["id"], row["content_hash"]) for row in rows], sort_keys=True).encode()
        ).hexdigest(),
    }
    jsonl = "".join(json.dumps({**row, "export": snapshot}, ensure_ascii=False) + "\n" for row in rows)
    filename = re.sub(r"[^a-zA-Z0-9_-]", "-", options.name).strip("-") or "dataset"
    if options.format == "zip":
        with tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as temporary:
            path = Path(temporary.name)
        try:
            with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("manifest.jsonl", jsonl)
                archive.writestr("selection.json", json.dumps(snapshot, indent=2))
                archive.writestr(
                    "README.txt",
                    "Audio dataset export from Resonance.\n"
                    "Manifest paths are relative to this archive. Source annotations describe original recordings.\n"
                    "Preserve attribution and review source licenses before use.\n"
                    "Grouped splits use speaker IDs where known, otherwise source recording IDs; proportions are approximate.\n",
                )
                for row, content in prepared:
                    archive.writestr(row["audio_path"], content)
                for attribution in ["ESC-50-LICENSE.txt", "RAVDESS-ATTRIBUTION.txt"]:
                    if (DATA / attribution).exists():
                        archive.write(DATA / attribution, f"attribution/{attribution}")
                archive.writestr(
                    "attribution/sources.json",
                    json.dumps(
                        [
                            {
                                "source": clip["source"],
                                "source_url": clip["source_url"],
                                "license": clip["license"],
                            }
                            for clip in clips
                        ],
                        indent=2,
                    ),
                )
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return FileResponse(
            path,
            media_type="application/zip",
            filename=f"{filename}.zip",
            background=BackgroundTask(path.unlink, missing_ok=True),
        )
    if options.format == "csv":
        buffer = io.StringIO()
        fields = sorted({key for row in rows for key in row}) + ["export_snapshot"]
        writer = csv.DictWriter(buffer, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    **{
                        key: json.dumps(value) if isinstance(value, (dict, list)) else value
                        for key, value in row.items()
                    },
                    "export_snapshot": json.dumps(snapshot),
                }
            )
        content, media = buffer.getvalue(), "text/csv"
    else:
        content, media = jsonl, "application/x-ndjson"
    return Response(
        content,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{filename}.{options.format}"'},
    )
