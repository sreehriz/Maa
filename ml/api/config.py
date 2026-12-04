"""Configuration constants for the Mother Phase 5B ML FastAPI backend."""

from __future__ import annotations

import os
from pathlib import Path

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
MATERNAL_DATASET_PATH = WORKSPACE_ROOT / "maternal_dataset.csv"

ALLOWED_ORIGINS: tuple[str, ...] = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
)

# Development-only symmetric signing key; never reuse in production deployments.
DEV_AUTH_SECRET = os.environ.get(
    "MOTHER_ML_DEV_AUTH_SECRET",
    "mother-phase5b-dev-only-hmac-secret-not-for-production",
)
DEV_AUTH_TOKEN_TTL_SECONDS = 3600
DEFAULT_ASHA_WORKER_COUNT = 61
