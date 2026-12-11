import pytest

from backend.evaluate import metrics


def test_perfect_and_reversed_relevance():
    assert metrics(["a", "b"], {"a": 1, "b": 1}) == {"recall_at_5": 1, "ndcg_at_5": 1, "success_at_1": 1}
    result = metrics(["irrelevant", "a"], {"a": 1})
    assert result["recall_at_5"] == 1
    assert result["ndcg_at_5"] == pytest.approx(0.63092975)
    assert result["success_at_1"] == 0


def test_empty_and_cutoff():
    assert metrics([], {})["ndcg_at_5"] == 0
    assert metrics(["x"] * 5 + ["a"], {"a": 1})["recall_at_5"] == 0
