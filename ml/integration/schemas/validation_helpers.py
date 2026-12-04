"""Shared low-level extraction and validation helpers for ML integration schemas."""

from __future__ import annotations

import math
from typing import Any, Mapping


def parse_finite_number(raw: Any) -> float | None:
    """Parse real finite numbers while rejecting booleans, strings, NaN, and inf."""
    if isinstance(raw, bool):
        return None
    if not isinstance(raw, (int, float)):
        return None
    val = float(raw)
    if not math.isfinite(val):
        return None
    return val


def extract_measurement_entry(
    payload: Mapping[str, Any],
    field_name: str,
    explicit_units: Mapping[str, str] | None = None,
) -> tuple[Any, str | None, str | None, bool]:
    """Extract (raw_value, unit, measurement_status, is_synthetic) from flexible inputs.

    Supports both scalar numbers with an optional companion `units` map and
    structured Mother measurement objects (`{value, unit, measurementStatus, isSynthetic}`).
    """
    entry = payload.get(field_name)
    companion_unit = explicit_units.get(field_name) if explicit_units else None

    if isinstance(entry, Mapping):
        raw_val = entry.get("value")
        raw_unit = entry.get("unit", companion_unit)
        unit = str(raw_unit).strip() if raw_unit is not None else None
        status_raw = entry.get("measurementStatus")
        status = str(status_raw).strip() if status_raw is not None else None
        is_synthetic = bool(entry.get("isSynthetic", False))
        return raw_val, unit, status, is_synthetic

    unit = str(companion_unit).strip() if companion_unit is not None else None
    return entry, unit, None, False


def normalize_unit_token(unit: str | None) -> str:
    """Normalize unit strings case-insensitively while stripping degree symbols/spaces."""
    if unit is None:
        return ""
    return unit.strip().lower().replace("°", "")


def check_provenance(
    field_name: str,
    status: str | None,
    is_synthetic: bool,
    allow_synthetic_demo: bool,
    unverified_fields: list[str],
) -> None:
    """Flag demo-estimated, pending, or synthetic records unless demo mode is explicit."""
    if allow_synthetic_demo:
        return
    if is_synthetic or status in ("estimated_demo", "pending"):
        unverified_fields.append(field_name)
