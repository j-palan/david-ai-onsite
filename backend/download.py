"""Download a deterministic, attributed corpus. Run: uv run python -m backend.download."""

import csv
import hashlib
import io
import json
from collections import Counter

import httpx
import numpy as np
import pyarrow.parquet as pq
import soundfile as sf

from backend.config import DATA

LIBRI_URL = (
    "https://huggingface.co/datasets/openslr/librispeech_asr/resolve/"
    "71cacbfb7e2354c4226d01e70d77d5fca3d04ba1/clean/validation/0000.parquet"
)
ESC_BASE = "https://raw.githubusercontent.com/karolpiczak/ESC-50/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6"
CATEGORIES = [
    "dog",
    "coughing",
    "rain",
    "footsteps",
    "clock_alarm",
    "chirping_birds",
    "door_wood_knock",
    "keyboard_typing",
]


def fetch(url, target):
    if target.exists():
        return
    print(f"Downloading {url}", flush=True)
    partial = target.with_suffix(".partial")
    with httpx.stream("GET", url, follow_redirects=True, timeout=120) as response:
        response.raise_for_status()
        with partial.open("wb") as out:
            for chunk in response.iter_bytes():
                out.write(chunk)
    partial.replace(target)


def describe(path):
    audio, sr = sf.read(path, dtype="float32")
    mono = audio.mean(axis=1) if audio.ndim == 2 else audio
    peaks = [round(float(np.max(np.abs(part))), 3) for part in np.array_split(mono, 72)]
    return {
        "duration": round(len(audio) / sr, 2),
        "sample_rate": sr,
        "peaks": peaks,
        "content_hash": hashlib.sha256(path.read_bytes()).hexdigest(),
    }


def main():
    audio_dir = DATA / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    raw = DATA / "raw"
    raw.mkdir(exist_ok=True)
    fetch(LIBRI_URL, raw / "dev-clean.parquet")
    if hashlib.sha256((raw / "dev-clean.parquet").read_bytes()).hexdigest() != (
        "c816e936fed8b83d5e3de28795bff1bcd3b46b3f1a5815bad4395d20186a9770"
    ):
        raise ValueError("LibriSpeech archive checksum mismatch; remove it and download again")
    clips = []
    counts = Counter()
    table = pq.read_table(raw / "dev-clean.parquet")
    for row in table.to_pylist():
        key = row["id"]
        speaker = str(row["speaker_id"])
        if counts[speaker] >= 5:
            continue
        content = row["audio"]["bytes"]
        info = sf.info(io.BytesIO(content))
        if not 2 <= info.duration <= 10:
            continue
        path = audio_dir / f"libri-{key}.flac"
        # Re-encode explicitly: mirrors may store a different audio container.
        audio, sr = sf.read(io.BytesIO(content))
        sf.write(path, audio, sr, format="FLAC")
        text = row["text"].capitalize()
        clips.append(
            {
                "id": f"libri-{key}",
                "source_id": key,
                "source": "LibriSpeech",
                "kind": "speech",
                "title": text,
                "transcript": text,
                "label": None,
                "file": path.name,
                "speaker": speaker,
                "source_url": "https://www.openslr.org/12",
                "license": "CC BY 4.0",
                **describe(path),
            }
        )
        counts[speaker] += 1
        if len(clips) == 40:
            break
    fetch(f"{ESC_BASE}/meta/esc50.csv", raw / "esc50.csv")
    counts = Counter()
    recordings = set()
    for row in csv.DictReader((raw / "esc50.csv").open()):
        category = row["category"]
        if category not in CATEGORIES or counts[category] >= 4 or row["src_file"] in recordings:
            continue
        path = audio_dir / row["filename"]
        fetch(f"{ESC_BASE}/audio/{path.name}", path)
        clips.append(
            {
                "id": f"esc-{path.stem}",
                "source_id": path.stem,
                "source": "ESC-50",
                "kind": "sound",
                "title": category.replace("_", " ").capitalize(),
                "transcript": None,
                "label": category,
                "file": path.name,
                "source_url": "https://github.com/karolpiczak/ESC-50",
                "license": "CC BY-NC 3.0",
                **describe(path),
            }
        )
        recordings.add(row["src_file"])
        counts[category] += 1
    fetch(f"{ESC_BASE}/LICENSE", DATA / "ESC-50-LICENSE.txt")
    if len(clips) != 72:
        raise ValueError(f"Expected 72 clips, got {len(clips)}")
    (DATA / "manifest.json").write_text(json.dumps(clips, indent=2))
    print(f"Ready: {len(clips)} clips ({sum(c['kind'] == 'speech' for c in clips)} speech)", flush=True)


if __name__ == "__main__":
    main()
