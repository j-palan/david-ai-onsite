"""Evaluate the live product API. No model mocks, no second database process."""

import argparse
import hashlib
import json
import math
from collections import defaultdict
from datetime import UTC, datetime
from statistics import mean

import httpx

from backend.config import DATA, ROOT


def metrics(ids, relevance, k=5):
    top = ids[:k]
    relevant = {key for key, grade in relevance.items() if grade > 0}
    dcg = sum((2 ** relevance.get(key, 0) - 1) / math.log2(rank + 2) for rank, key in enumerate(top))
    ideal = sum(
        (2**grade - 1) / math.log2(rank + 2)
        for rank, grade in enumerate(sorted(relevance.values(), reverse=True)[:k])
    )
    return {
        "recall_at_5": len(set(top) & relevant) / len(relevant) if relevant else 0,
        "ndcg_at_5": dcg / ideal if ideal else 0,
        "success_at_1": int(bool(top) and top[0] in relevant),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--output", default=str(ROOT / "evals" / "results.json"))
    args = parser.parse_args()
    clips = json.loads((DATA / "manifest.json").read_text())
    expected = json.loads((ROOT / "evals" / "corpus.json").read_text())
    actual = [{"id": clip["id"], "sha256": clip["content_hash"]} for clip in clips]
    if actual != expected:
        raise SystemExit("Corpus differs from the versioned evaluation corpus. Review judgments first.")
    cases = json.loads((ROOT / "evals" / "queries.json").read_text())
    rows = []
    with httpx.Client(base_url=args.url, timeout=120) as client:
        health = client.get("/api/health").raise_for_status().json()
        if not health["ready"]:
            raise SystemExit("API is not ready. Start make serve and wait for models to load.")
        for case in cases:
            relevance = case.get("relevance") or {
                clip["id"]: 1 for clip in clips if clip["label"] == case["category"]
            }
            for name, mode, strategy in [
                ("transcript", "transcript", "relative"),
                ("audio", "audio", "relative"),
                ("combined", "combined", "relative"),
                ("rrf", "combined", "rrf"),
            ]:
                response = client.post(
                    "/api/search",
                    json={"query": case["query"], "mode": mode, "strategy": strategy, "limit": 5},
                )
                response.raise_for_status()
                data = response.json()
                ids = [clip["id"] for clip in data["results"]]
                rows.append(
                    {
                        "id": case["id"],
                        "task": case["task"],
                        "split": case["split"],
                        "strategy": name,
                        "query": case["query"],
                        "top_5": ids,
                        "elapsed_ms": data["elapsed_ms"],
                        **metrics(ids, relevance),
                    }
                )
        for category in sorted({clip["label"] for clip in clips if clip["label"]}):
            examples = [clip for clip in clips if clip["label"] == category]
            source = examples[0]
            relevance = {clip["id"]: 1 for clip in examples[1:]}
            data = (
                client.get(f"/api/clips/{source['id']}/similar", params={"limit": 5})
                .raise_for_status()
                .json()
            )
            ids = [clip["id"] for clip in data["results"]]
            if source["id"] in ids:
                raise RuntimeError("Audio evaluation leaked its query clip into the results")
            rows.append(
                {
                    "id": f"example-{category}",
                    "task": "audio-example",
                    "split": "test",
                    "strategy": "audio",
                    "query": source["id"],
                    "top_5": ids,
                    "elapsed_ms": data["elapsed_ms"],
                    **metrics(ids, relevance),
                }
            )
        absent = []
        for query in ["a spaceship firing a laser", "a customer asking for a refund"]:
            data = client.post("/api/search", json={"query": query, "limit": 3}).raise_for_status().json()
            absent.append({"query": query, "top_3": [clip["title"] for clip in data["results"]]})
    groups = defaultdict(list)
    for row in rows:
        groups[(row["split"], row["task"], row["strategy"])].append(row)
    summary = []
    for (split, task, strategy), group in sorted(groups.items()):
        times = sorted(row["elapsed_ms"] for row in group)
        record = {
            "split": split,
            "task": task,
            "strategy": strategy,
            "queries": len(group),
            **{
                name: round(mean(row[name] for row in group), 4)
                for name in ["recall_at_5", "ndcg_at_5", "success_at_1"]
            },
            "p95_ms": times[math.ceil(len(times) * 0.95) - 1],
        }
        summary.append(record)
        print(
            f"{split:4} {task:13} {strategy:10} n={len(group):2} "
            f"R@5={record['recall_at_5']:.3f} nDCG@5={record['ndcg_at_5']:.3f} "
            f"top1={record['success_at_1']:.3f} p95={record['p95_ms']}ms"
        )
    report = {
        "created_at": datetime.now(UTC).isoformat(),
        "models": health["models"],
        "corpus_sha256": hashlib.sha256(json.dumps(actual, sort_keys=True).encode()).hexdigest(),
        "summary": summary,
        "queries": rows,
        "absent_concepts": absent,
    }
    from pathlib import Path

    Path(args.output).write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
