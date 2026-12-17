"""Provider-independent local embedding interface for offline-first hybrid RAG."""

from __future__ import annotations

import hashlib
import math
import re
from abc import ABC, abstractmethod

_TOKEN_RE = re.compile(r"[A-Za-z0-9\u0900-\u097F\u0C80-\u0CFF\u0D00-\u0D7F]+")


class EmbeddingProvider(ABC):
    """Abstract text embedding interface replaceable by remote/dense embedders later."""

    @abstractmethod
    def embed_text(self, text: str) -> list[float]:
        """Compute L2-normalized embedding vector for text."""


class LocalHashedTfidfEmbeddingProvider(EmbeddingProvider):
    """Offline-capable deterministic hashed n-gram embedding (zero external dependencies)."""

    def __init__(self, dimensions: int = 128) -> None:
        self._dimensions = max(32, dimensions)

    def embed_text(self, text: str) -> list[float]:
        vec = [0.0] * self._dimensions
        tokens = _TOKEN_RE.findall(text.lower())
        if not tokens:
            return vec

        features: list[str] = list(tokens)
        for tok in tokens:
            if len(tok) >= 4:
                for idx in range(len(tok) - 2):
                    features.append(f"3g:{tok[idx:idx+3]}")

        for feat in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            bucket = int.from_bytes(digest[:4], "little") % self._dimensions
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            weight = 1.5 if not feat.startswith("3g:") else 0.5
            vec[bucket] += sign * weight

        norm = math.sqrt(sum(v * v for v in vec))
        if norm > 0.0:
            vec = [v / norm for v in vec]
        return vec


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Compute bounded [0, 1] cosine similarity between equal-length vectors."""
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    return max(0.0, min(1.0, dot))
