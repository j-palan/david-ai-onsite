import uuid
from collections import defaultdict
from statistics import mean, pstdev

from backend.config import COLLECTION
from backend.metadata import Filters


def fuse(rankings, k=60, strategy="relative"):
    """Normalize within each space; take the strongest signal without a coverage bonus.

    Speech has two vectors; sounds have only one. Summed RRF systematically rewards
    speech for existing in both lists. Max z-score fusion gives each clip one vote,
    using relative prominence rather than comparing unrelated cosine scales.
    RRF remains available as an evaluation baseline.
    """
    scores = defaultdict(float)
    evidence = defaultdict(dict)
    payloads = {}
    for space, hits in rankings.items():
        center = mean(hit.score for hit in hits) if hits else 0
        spread = pstdev(hit.score for hit in hits) if len(hits) > 1 else 0
        for rank, hit in enumerate(hits, 1):
            key = hit.payload["id"]
            if strategy == "rrf":
                scores[key] += 1 / (k + rank)
            else:
                strength = (hit.score - center) / spread if spread > 1e-8 else 0
                scores[key] = max(scores.get(key, float("-inf")), strength)
            evidence[key][space] = {"rank": rank, "similarity": round(hit.score, 4)}
            payloads[key] = hit.payload
    return [
        {**payloads[key], "score": round(scores[key], 6), "matches": evidence[key]}
        for key in sorted(scores, key=lambda key: (-scores[key], key))
    ]


class Search:
    def __init__(self, client, encoders):
        self.client, self.encoders = client, encoders

    def run(self, query, mode="combined", kind=None, limit=20, strategy="relative", filters=None):
        spaces = ["transcript", "audio"] if mode == "combined" else [mode]
        query_filter = (filters or Filters(kind=kind)).qdrant()
        rankings = {
            space: self.client.query_points(
                COLLECTION,
                query=self.encoders.query(query, space),
                using=space,
                query_filter=query_filter,
                limit=max(50, limit),
                with_payload=True,
            ).points
            for space in spaces
        }
        return fuse(rankings, strategy=strategy)[:limit]

    def similar(self, clip_id, kind=None, limit=20, filters=None):
        point_id = str(uuid.uuid5(uuid.NAMESPACE_URL, clip_id))
        points = self.client.retrieve(COLLECTION, [point_id], with_vectors=["audio"])
        if not points:
            raise KeyError(clip_id)
        hits = self.client.query_points(
            COLLECTION,
            query=points[0].vector["audio"],
            using="audio",
            query_filter=(filters or Filters(kind=kind)).qdrant(exclude=point_id),
            limit=limit,
            with_payload=True,
        ).points
        return fuse({"audio": hits})
