import hashlib
import io
import json
import zipfile

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient
from pydantic import ValidationError
from qdrant_client import QdrantClient, models

from backend import exports
from backend.app import app
from backend.audio import properties
from backend.exports import ExportRequest, prepare
from backend.metadata import Filters, summarize
from backend.search import Search


@pytest.fixture
def corpus(tmp_path, monkeypatch):
    directory = tmp_path / "audio"
    directory.mkdir()
    clips = []
    for key, seconds, emotion in [("long", 12, "angry"), ("short", 3, None)]:
        audio = np.column_stack([np.sin(np.arange(seconds * 48000) * 0.02) * 0.4] * 2)
        path = directory / f"{key}.wav"
        sf.write(path, audio, 48000, subtype="PCM_16")
        waveform, sr = sf.read(path, dtype="float32")
        clips.append(
            {
                "id": key,
                "file": path.name,
                "title": key,
                "kind": "speech",
                "source": "RAVDESS",
                "source_id": key,
                "source_split": "unsplit",
                "transcript": "An entire source utterance",
                "transcript_source": "source_annotation",
                "emotion": emotion,
                "emotion_source": "source_annotation" if emotion else None,
                "language": "en",
                "speaker_id": "RAVDESS:actor-01",
                "split_group": "RAVDESS:actor-01",
                "recording_id": key,
                "license": "CC BY-NC-SA 4.0",
                "encoding": "PCM_16",
                "source_url": "https://zenodo.org/records/1188976",
                "segment_start": 0,
                "segment_end": seconds,
                "source_duration": seconds,
                "content_hash": hashlib.sha256(path.read_bytes()).hexdigest(),
                **properties(waveform, sr),
            }
        )
    monkeypatch.setattr(exports, "DATA", tmp_path)
    monkeypatch.setattr(app.state, "clips", {clip["id"]: clip for clip in clips}, raising=False)
    monkeypatch.setattr(app.state, "index", {}, raising=False)
    return clips, directory


def test_metadata_filters_apply_before_vector_limit(corpus):
    clips, _ = corpus
    client = QdrantClient(":memory:")
    client.create_collection(
        "clips", vectors_config={"audio": models.VectorParams(size=2, distance="Cosine")}
    )
    import uuid

    for clip in clips:
        client.upsert(
            "clips",
            [
                models.PointStruct(
                    id=str(uuid.uuid5(uuid.NAMESPACE_URL, clip["id"])),
                    vector={"audio": [0.6, 0.8] if clip["id"] == "long" else [1.0, 0.0]},
                    payload=clip,
                )
            ],
        )

    class Encoder:
        def query(self, text, space):
            return [1.0, 0.0]

    search = Search(client, Encoder())
    filters = Filters(min_duration=10, emotion="angry", channels=2, max_silence=0.1)
    hits = search.run("speech", mode="audio", limit=1, filters=filters)
    assert [hit["id"] for hit in hits] == ["long"]
    assert [clip["id"] for clip in clips if filters.matches(clip)] == ["long"]
    assert search.run("speech", mode="audio", filters=Filters(clip_ids=[])) == []
    assert [hit["id"] for hit in search.run("speech", mode="audio", filters=Filters(emotion="unknown"))] == [
        "short"
    ]
    client.close()


def test_duration_validation_and_unknown_emotion(corpus):
    clips, _ = corpus
    with pytest.raises(ValidationError):
        Filters(min_duration=12, max_duration=10)
    with pytest.raises(ValidationError):
        Filters(max_silence=1.5)
    with pytest.raises(ValidationError):
        Filters(min_duration=float("nan"))
    assert not Filters(emotion="neutral").matches(clips[1])
    assert Filters(emotion="unknown").matches(clips[1])
    assert summarize(clips)["speakers"] == 1
    assert summarize(clips)["duration"] == 15


def test_full_length_resampled_export_preserves_provenance(corpus):
    clips, directory = corpus
    options = ExportRequest(clip_ids=["long"], format="zip", sample_rate=16000, mono=True)
    row, content = prepare(clips[0], options, directory)
    audio, rate = sf.read(io.BytesIO(content))
    assert rate == 16000 and audio.shape == (192000,)
    assert row["duration"] == 12 and row["channels"] == 1
    assert row["source_duration"] == 12 and row["source_sample_rate"] == 48000
    assert row["source_channels"] == 2 and row["source_content_hash"] == clips[0]["content_hash"]
    assert row["transcript"] == clips[0]["transcript"]
    assert row["segment_start"] == 0 and row["segment_end"] == 12
    assert row["content_hash"] == hashlib.sha256(content).hexdigest()
    assert row["emotion"] == "angry" and row["annotation_scope"] == "source_recording"


def test_zip_and_manifest_exports_preserve_originals_and_source_splits(corpus):
    client = TestClient(app)
    response = client.post(
        "/api/exports",
        json={"clip_ids": ["long", "short"], "format": "zip", "name": "my dataset"},
    )
    assert response.status_code == 200
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        rows = [json.loads(line) for line in archive.read("manifest.jsonl").decode().splitlines()]
        assert all("split" not in row for row in rows)
        assert all(row["source_split"] == "unsplit" for row in rows)
        assert rows[0]["transcript"] == corpus[0][0]["transcript"]
        assert "selection.json" in archive.namelist()
        for row in rows:
            assert hashlib.sha256(archive.read(row["audio_path"])).hexdigest() == row["content_hash"]
    manifest = client.post("/api/exports", json={"clip_ids": ["long"], "format": "jsonl"})
    assert manifest.status_code == 200
    assert json.loads(manifest.text)["source_content_hash"] == corpus[0][0]["content_hash"]
    assert client.post("/api/exports", json={"clip_ids": ["missing"]}).status_code == 422
    assert (
        client.post("/api/exports", json={"clip_ids": ["short"], "format": "zip", "duration": 10}).status_code
        == 422
    )
    assert client.post("/api/exports", json={"clip_ids": ["long"], "sample_rate": 16000}).status_code == 422
    assert client.post("/api/exports", json={"clip_ids": ["long", "long"]}).status_code == 422


def test_browse_and_search_share_filter_validation(corpus):
    client = TestClient(app)
    response = client.post("/api/browse", json={"min_duration": 10, "emotion": "angry"})
    assert response.status_code == 200
    assert response.json()["summary"]["count"] == 1
    assert response.json()["results"][0]["id"] == "long"
    assert client.post("/api/browse", json={"min_duration": 12, "max_duration": 3}).status_code == 422
    assert (
        client.post("/api/search", json={"query": "test", "min_duration": 12, "max_duration": 3}).status_code
        == 422
    )


def test_removed_export_options_are_rejected(corpus):
    client = TestClient(app)
    for removed in [{"duration": 10}, {"assign_splits": True}, {"seed": "test"}]:
        response = client.post("/api/exports", json={"clip_ids": ["long"], "format": "zip", **removed})
        assert response.status_code == 422


@pytest.mark.parametrize("query", ["angry", "anger", "angry speech"])
def test_emotion_search_agrees_with_filter_and_honors_other_constraints(corpus, query):
    client = TestClient(app)
    response = client.post("/api/search", json={"query": query, "min_duration": 10})
    assert response.status_code == 200
    search = response.json()
    browse = client.post("/api/browse", json={"emotion": "angry", "min_duration": 10}).json()
    assert [clip["id"] for clip in search["results"]] == [clip["id"] for clip in browse["results"]]
    assert search["interpreted_emotion"] == "angry"
    assert search["eligible_total"] == search["summary"]["count"] == 1
    assert client.post("/api/search", json={"query": query, "source": "ESC-50"}).json()["results"] == []
    assert client.post("/api/search", json={"query": query, "clip_ids": []}).json()["results"] == []
    assert client.post("/api/search", json={"query": query, "emotion": "happy"}).status_code == 422
