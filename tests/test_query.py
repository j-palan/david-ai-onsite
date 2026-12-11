import pytest

from backend.metadata import Filters
from backend.query import resolve_emotion_query


@pytest.mark.parametrize(
    ("query", "emotion"),
    [
        ("angry", "angry"),
        (" Anger! ", "angry"),
        ("show me angry speech", "angry"),
        ("sadness", "sad"),
        ("happy clips", "happy"),
        ("fear", "fearful"),
    ],
)
def test_emotion_requests_resolve_to_source_label_and_preserve_scope(query, emotion):
    original = Filters(source="RAVDESS", min_duration=3, clip_ids=["example"])
    resolved, interpreted = resolve_emotion_query(query, original)
    assert interpreted == emotion and resolved.emotion == emotion
    assert resolved.source == "RAVDESS" and resolved.min_duration == 3
    assert resolved.clip_ids == ["example"]
    assert original.emotion is None


@pytest.mark.parametrize(
    "query",
    [
        "anger management",
        "happy birthday",
        "not angry",
        '"angry"',
        "angry or sad",
        "angry dog barking",
        "anger123",
        "someone talking about anger",
    ],
)
def test_general_and_ambiguous_queries_stay_semantic(query):
    filters = Filters()
    resolved, interpreted = resolve_emotion_query(query, filters)
    assert resolved is filters and interpreted is None


def test_explicit_conflicting_emotion_is_not_silently_overridden():
    with pytest.raises(ValueError, match="filter is set to happy"):
        resolve_emotion_query("anger", Filters(emotion="happy"))
    assert resolve_emotion_query("anger", Filters(emotion="angry"))[0].emotion == "angry"
