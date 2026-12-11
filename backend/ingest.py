"""Build an index offline; content/model keyed embedding cache makes reruns cheap."""

import hashlib
import json
import uuid

from qdrant_client import QdrantClient, models

from backend.config import COLLECTION, DATA, PREPROCESS_VERSION
from backend.embeddings import Encoders


def main():
    clips = json.loads((DATA / "manifest.json").read_text())
    encoders = Encoders()
    revisions = encoders.revisions()
    cache = DATA / "embeddings"
    cache.mkdir(exist_ok=True)
    client = QdrantClient(path=str(DATA / "qdrant"))
    # Offline rebuild: the API must be stopped while local Qdrant is being written.
    if client.collection_exists(COLLECTION):
        client.delete_collection(COLLECTION)
    client.create_collection(
        COLLECTION,
        vectors_config={
            "transcript": models.VectorParams(size=384, distance=models.Distance.COSINE),
            "audio": models.VectorParams(size=512, distance=models.Distance.COSINE),
        },
    )
    for index, clip in enumerate(clips):
        fingerprint = hashlib.sha256(
            json.dumps([clip["content_hash"], clip["transcript"], revisions, PREPROCESS_VERSION]).encode()
        ).hexdigest()
        cached = cache / f"{fingerprint}.json"
        if cached.exists():
            vectors = json.loads(cached.read_text())
        else:
            vectors = {"audio": encoders.audio(DATA / "audio" / clip["file"])}
            if clip["transcript"]:
                vectors["transcript"] = encoders.query(clip["transcript"], "transcript")
            cached.write_text(json.dumps(vectors))
        client.upsert(
            COLLECTION,
            [
                models.PointStruct(
                    id=str(uuid.uuid5(uuid.NAMESPACE_URL, clip["id"])), vector=vectors, payload=clip
                )
            ],
        )
        print(f"[{index + 1}/{len(clips)}] {clip['id']}", flush=True)
    (DATA / "index.json").write_text(
        json.dumps(
            {
                "count": len(clips),
                "revisions": revisions,
                "preprocessing": PREPROCESS_VERSION,
                "manifest_sha256": hashlib.sha256((DATA / "manifest.json").read_bytes()).hexdigest(),
            },
            indent=2,
        )
    )
    client.close()


if __name__ == "__main__":
    main()
