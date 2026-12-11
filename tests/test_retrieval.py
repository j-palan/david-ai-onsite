"""Retrieval contract tests use real local Qdrant, with tiny deterministic vectors."""

import uuid

import pytest
from qdrant_client import QdrantClient, models

from backend.config import COLLECTION
from backend.search import Search, fuse


class Encoders:
    def query(self, text, space):
        return [1.0, 0.0]


@pytest.fixture
def search():
    client = QdrantClient(":memory:")
    client.create_collection(
        COLLECTION,
        vectors_config={
            name: models.VectorParams(size=2, distance=models.Distance.COSINE)
            for name in ("transcript", "audio")
        },
    )
    for key, kind, vectors in [
        ("spoken", "speech", {"transcript": [1.0, 0.0], "audio": [0.0, 1.0]}),
        ("bark", "sound", {"audio": [1.0, 0.0]}),
        ("bark2", "sound", {"audio": [0.9, 0.1]}),
    ]:
        client.upsert(
            COLLECTION,
            [
                models.PointStruct(
                    id=str(uuid.uuid5(uuid.NAMESPACE_URL, key)),
                    vector=vectors,
                    payload={"id": key, "kind": kind},
                )
            ],
        )
    yield Search(client, Encoders())
    client.close()


def test_modes_search_their_own_vector_spaces(search):
    assert search.run("test", mode="transcript")[0]["id"] == "spoken"
    assert search.run("test", mode="audio")[0]["id"] == "bark"
    assert len(search.run("test", mode="transcript")) == 1


def test_filters_apply_before_ranking_and_limit(search):
    hits = search.run("test", kind="sound", limit=1)
    assert len(hits) == 1
    assert hits[0]["id"] == "bark"
    assert "transcript" not in hits[0]["matches"]


def test_similar_excludes_self_and_obeys_filter(search):
    hits = search.similar("bark", kind="sound")
    assert [hit["id"] for hit in hits] == ["bark2"]
    with pytest.raises(KeyError):
        search.similar("unknown")


def test_fusion_uses_ranks_instead_of_unrelated_score_scales():
    def hit(key, score):
        return models.ScoredPoint(id=1, version=0, score=score, payload={"id": key})

    results = fuse(
        {
            "audio": [hit("both", 0.01), hit("audio", 0.009)],
            "transcript": [hit("text", 0.99), hit("both", 0.98)],
        }
    )
    assert results[0]["id"] == "both"
    assert set(results[0]["matches"]) == {"audio", "transcript"}
