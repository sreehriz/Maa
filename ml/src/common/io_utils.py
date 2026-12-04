"""Shared file path, checksum, and JSON utilities for Mother ML."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

ML_ROOT = Path(__file__).resolve().parents[2]
DATASETS_RAW_DIR = ML_ROOT / "datasets" / "raw"
DATASETS_PROCESSED_DIR = ML_ROOT / "datasets" / "processed"
MODELS_DIR = ML_ROOT / "models"
REPORTS_DIR = ML_ROOT / "reports"
PLOTS_DIR = REPORTS_DIR / "plots"


def compute_sha256(file_path: Path) -> str:
    """Compute hex SHA-256 checksum for dataset versioning traceability."""
    digest = hashlib.sha256()
    with file_path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def ensure_output_dirs() -> None:
    """Create processed dataset, model, and report directories if missing."""
    for folder in (DATASETS_PROCESSED_DIR, MODELS_DIR, REPORTS_DIR, PLOTS_DIR):
        folder.mkdir(parents=True, exist_ok=True)


def save_json(payload: Any, path: Path) -> None:
    """Write formatted UTF-8 JSON to disk."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, default=str), encoding="utf-8")


def load_json(path: Path) -> Any:
    """Load UTF-8 JSON from disk."""
    return json.loads(path.read_text(encoding="utf-8"))
