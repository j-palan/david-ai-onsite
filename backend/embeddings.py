"""Two independent embedding spaces. Model instances live for the process lifetime."""

import math
from functools import lru_cache

import numpy as np
import soundfile as sf
import torch
from scipy.signal import resample_poly
from sentence_transformers import SentenceTransformer
from transformers import ClapModel, ClapProcessor

from backend.config import AUDIO_MODEL, AUDIO_REVISION, TEXT_MODEL, TEXT_REVISION

torch.set_num_threads(4)


class Encoders:
    def __init__(self):
        self.text = SentenceTransformer(TEXT_MODEL, revision=TEXT_REVISION, device="cpu")
        self.processor = ClapProcessor.from_pretrained(AUDIO_MODEL, revision=AUDIO_REVISION)
        self.clap = ClapModel.from_pretrained(AUDIO_MODEL, revision=AUDIO_REVISION).eval()
        self.query = lru_cache(maxsize=256)(self._query)

    def _query(self, text, space):
        if space == "transcript":
            return self.text.encode(text, normalize_embeddings=True).tolist()
        with torch.inference_mode():
            inputs = self.processor(text=[text], return_tensors="pt", padding=True)
            vector = self.clap.get_text_features(**inputs)
        return self.normalize(vector)

    def audio(self, path):
        audio, sr = sf.read(path, dtype="float32", always_2d=True)
        audio = audio.mean(axis=1)
        if sr != 48000:
            divisor = math.gcd(sr, 48000)
            audio = resample_poly(audio, 48000 // divisor, sr // divisor).astype(np.float32)
        vectors, weights = [], []
        with torch.inference_mode():
            for start in range(0, len(audio), 480000):
                window = audio[start : start + 480000]
                inputs = self.processor(audio=[window], sampling_rate=48000, return_tensors="pt")
                vectors.append(self.clap.get_audio_features(**inputs))
                weights.append(len(window) / len(audio))
        vector = sum(value * weight for value, weight in zip(vectors, weights, strict=True))
        return self.normalize(vector)

    @staticmethod
    def normalize(vector):
        return torch.nn.functional.normalize(vector, dim=-1)[0].cpu().tolist()

    def revisions(self):
        return {"text": self.text[0].auto_model.config._commit_hash, "audio": self.clap.config._commit_hash}
