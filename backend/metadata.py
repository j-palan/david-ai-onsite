"""Shared eligibility rules for browsing, vector search, and export selections."""

import uuid
from collections import Counter
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from qdrant_client import models

Emotion = Literal["neutral", "calm", "happy", "sad", "angry", "fearful", "disgust", "surprised", "unknown"]


class Filters(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    kind: Literal["speech", "sound"] | None = None
    source: Literal["LibriSpeech", "ESC-50", "RAVDESS"] | None = None
    emotion: Emotion | None = None
    language: Literal["en", "unknown"] | None = None
    min_duration: float | None = Field(default=None, ge=0, le=3600)
    max_duration: float | None = Field(default=None, gt=0, le=3600)
    sample_rate: int | None = Field(default=None, ge=8000, le=192000)
    channels: int | None = Field(default=None, ge=1, le=8)
    max_silence: float | None = Field(default=None, ge=0, le=1)
    max_clipping: float | None = Field(default=None, ge=0, le=1)
    clip_ids: list[str] | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def duration_order(self):
        if (
            self.min_duration is not None
            and self.max_duration is not None
            and self.min_duration > self.max_duration
        ):
            raise ValueError("Minimum duration must be no greater than maximum duration")
        return self

    def matches(self, clip):
        for name in ["kind", "source", "emotion", "language", "sample_rate", "channels"]:
            value = getattr(self, name)
            if value is not None and clip.get(name) != (None if value == "unknown" else value):
                return False
        for name, minimum, maximum in [
            ("duration", self.min_duration, self.max_duration),
            ("silence_ratio", None, self.max_silence),
            ("clipping_ratio", None, self.max_clipping),
        ]:
            if minimum is not None or maximum is not None:
                value = clip.get(name)
                if (
                    value is None
                    or (minimum is not None and value < minimum)
                    or (maximum is not None and value > maximum)
                ):
                    return False
        return self.clip_ids is None or clip["id"] in self.clip_ids

    def qdrant(self, exclude=None):
        conditions = []
        for name in ["kind", "source", "emotion", "language", "sample_rate", "channels"]:
            value = getattr(self, name)
            if value == "unknown":
                conditions.append(models.IsNullCondition(is_null=models.PayloadField(key=name)))
            elif value is not None:
                conditions.append(models.FieldCondition(key=name, match=models.MatchValue(value=value)))
        for name, minimum, maximum in [
            ("duration", self.min_duration, self.max_duration),
            ("silence_ratio", None, self.max_silence),
            ("clipping_ratio", None, self.max_clipping),
        ]:
            if minimum is not None or maximum is not None:
                conditions.append(
                    models.FieldCondition(key=name, range=models.Range(gte=minimum, lte=maximum))
                )
        if self.clip_ids is not None:
            # An empty selection must match nothing, rather than dropping the filter.
            conditions.append(
                models.HasIdCondition(
                    has_id=[str(uuid.uuid5(uuid.NAMESPACE_URL, key)) for key in self.clip_ids]
                    or [str(uuid.UUID(int=0))]
                )
            )
        return models.Filter(
            must=conditions, must_not=[models.HasIdCondition(has_id=[exclude])] if exclude else None
        )


def summarize(clips):
    def counts(key):
        return dict(sorted(Counter(str(clip.get(key) or "unknown") for clip in clips).items()))

    return {
        "count": len(clips),
        "duration": round(sum(clip["duration"] for clip in clips), 3),
        "speakers": len({clip["speaker_id"] for clip in clips if clip.get("speaker_id")}),
        "split_groups": len({clip["split_group"] for clip in clips if clip.get("split_group")}),
        "sources": counts("source"),
        "emotions": counts("emotion"),
        "sample_rates": counts("sample_rate"),
        "licenses": counts("license"),
        "transcripts": sum(bool(clip.get("transcript")) for clip in clips),
    }
