"""Download a deterministic, attributed corpus. Run: uv run python -m backend.download."""

import csv
import hashlib
import io
import json
import zipfile
from collections import Counter

import httpx
import numpy as np
import pyarrow.parquet as pq
import soundfile as sf

from backend.audio import properties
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
        **properties(audio, sr),
        "encoding": sf.info(path).subtype,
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
    rows = table.to_pylist()
    for row in rows:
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
                "recording_id": f"esc-{row['src_file']}",
                "source_split": f"fold-{row['fold']}",
                **describe(path),
            }
        )
        recordings.add(row["src_file"])
        counts[category] += 1
    fetch(f"{ESC_BASE}/LICENSE", DATA / "ESC-50-LICENSE.txt")
    if len(clips) != 72:
        raise ValueError(f"Expected 72 clips, got {len(clips)}")
    # Add genuinely longer speech; exact-length exports can take a ten-second window.
    long_count = 0
    long_speakers = set()
    for row in rows:
        speaker = str(row["speaker_id"])
        if speaker in long_speakers:
            continue
        content = row["audio"]["bytes"]
        if not 10.5 <= sf.info(io.BytesIO(content)).duration <= 20:
            continue
        key = row["id"]
        path = audio_dir / f"libri-{key}.flac"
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
        long_speakers.add(speaker)
        long_count += 1
        if long_count == 8:
            break
    ravdess = raw / "ravdess-speech.zip"
    fetch("https://zenodo.org/api/records/1188976/files/Audio_Speech_Actors_01-24.zip/content", ravdess)
    if hashlib.md5(ravdess.read_bytes()).hexdigest() != "bc696df654c87fed845eb13823edef8a":
        raise ValueError("RAVDESS checksum mismatch")
    emotions = ["neutral", "calm", "happy", "sad", "angry", "fearful", "disgust", "surprised"]
    with zipfile.ZipFile(ravdess) as archive:
        for actor in range(1, 5):
            statement = 1 if actor % 2 else 2
            for index, emotion in enumerate(emotions, 1):
                filename = f"03-01-{index:02}-01-{statement:02}-01-{actor:02}.wav"
                path = audio_dir / f"ravdess-{filename}"
                path.write_bytes(archive.read(f"Actor_{actor:02}/{filename}"))
                text = "Kids are talking by the door." if statement == 1 else "Dogs are sitting by the door."
                clips.append(
                    {
                        "id": f"ravdess-{path.stem.removeprefix('ravdess-')}",
                        "source_id": filename[:-4],
                        "source": "RAVDESS",
                        "kind": "speech",
                        "title": text,
                        "transcript": text,
                        "label": None,
                        "file": path.name,
                        "speaker": f"actor-{actor:02}",
                        "emotion": emotion,
                        "emotion_source": "source_annotation",
                        "delivery": "acted",
                        "emotion_intensity": "normal",
                        "source_split": "unsplit",
                        "source_url": "https://zenodo.org/records/1188976",
                        "license": "CC BY-NC-SA 4.0",
                        **describe(path),
                    }
                )
    for clip in clips:
        clip.setdefault("emotion", None)
        clip.setdefault("emotion_source", None)
        clip.setdefault("delivery", "read" if clip["source"] == "LibriSpeech" else None)
        clip.setdefault("speaker", None)
        clip["speaker_id"] = f"{clip['source']}:{clip['speaker']}" if clip["speaker"] else None
        clip.setdefault("recording_id", clip["id"])
        clip["split_group"] = clip["speaker_id"] or clip["recording_id"]
        clip.setdefault("source_split", "dev-clean")
        clip["language"] = "en" if clip["kind"] == "speech" else None
        clip["transcript_source"] = "source_annotation" if clip["transcript"] else None
        clip["source_duration"] = clip["duration"]
        clip["segment_start"] = 0
        clip["segment_end"] = clip["duration"]
    (DATA / "RAVDESS-ATTRIBUTION.txt").write_text(
        "RAVDESS — Livingstone, S. R. & Russo, F. A. (2018).\n"
        "https://doi.org/10.5281/zenodo.1188976\n"
        "https://doi.org/10.1371/journal.pone.0196391\n"
        "License: CC BY-NC-SA 4.0 — https://creativecommons.org/licenses/by-nc-sa/4.0/\n"
        "Acted emotional speech. Labels describe the source recording conditions, not inferred emotion.\n"
    )
    if len(clips) != 112:
        raise ValueError(f"Expected 112 clips, got {len(clips)}")
    (DATA / "manifest.json").write_text(json.dumps(clips, indent=2))
    print(f"Ready: {len(clips)} clips ({sum(c['kind'] == 'speech' for c in clips)} speech)", flush=True)


if __name__ == "__main__":
    main()
