"""Measured waveform properties, shared by ingestion and transformed exports."""

import numpy as np


def properties(audio, sr):
    mono = audio.mean(axis=1) if audio.ndim == 2 else audio
    frames = np.array_split(mono, max(1, len(mono) // max(1, sr // 50)))
    silence = np.mean([np.sqrt(np.mean(part**2)) < 0.01 for part in frames if len(part)])
    return {
        "duration": len(audio) / sr,
        "sample_rate": sr,
        "channels": 1 if audio.ndim == 1 else audio.shape[1],
        "silence_ratio": round(float(silence), 4),
        "clipping_ratio": round(float(np.mean(np.abs(audio) >= 0.999)), 6),
        "quality_method": "20ms RMS below -40 dBFS; samples at or above 0.999 full scale",
    }
