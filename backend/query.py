"""Interpret unambiguous emotion requests without rewriting general text queries."""

import re

from backend.metadata import Filters

EMOTION_ALIASES = {
    "anger": "angry",
    "angry": "angry",
    "happiness": "happy",
    "happy": "happy",
    "sadness": "sad",
    "sad": "sad",
    "calmness": "calm",
    "calm": "calm",
    "fear": "fearful",
    "fearful": "fearful",
    "afraid": "fearful",
    "disgust": "disgust",
    "disgusted": "disgust",
    "surprise": "surprised",
    "surprised": "surprised",
    "neutrality": "neutral",
    "neutral": "neutral",
}
REQUEST_WORDS = {
    "a",
    "an",
    "the",
    "of",
    "with",
    "show",
    "me",
    "find",
    "please",
    "audio",
    "clip",
    "clips",
    "speech",
    "voice",
    "voices",
    "speaker",
    "speakers",
    "recording",
    "recordings",
    "sample",
    "samples",
    "emotion",
    "emotional",
    "someone",
}


def resolve_emotion_query(query: str, filters: Filters):
    # Quotes, negations, multiple emotions, and substantive extra words stay semantic.
    words = re.findall(r"\w+", query.casefold())
    emotions = {EMOTION_ALIASES[word] for word in words if word in EMOTION_ALIASES}
    if (
        len(emotions) != 1
        or any(mark in query for mark in ['"', "'", "“", "”"])
        or any(word not in EMOTION_ALIASES and word not in REQUEST_WORDS for word in words)
    ):
        return filters, None
    emotion = emotions.pop()
    if filters.emotion is not None and filters.emotion != emotion:
        raise ValueError(
            f"The query asks for {emotion} clips, but the emotion filter is set to {filters.emotion}. "
            "Clear or change the emotion filter."
        )
    return filters.model_copy(update={"emotion": emotion}), emotion
