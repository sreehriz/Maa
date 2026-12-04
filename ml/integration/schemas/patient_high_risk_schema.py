"""Strict input schema and validator for Model 1 (Patient High-Risk Prediction)."""

from __future__ import annotations

from typing import Any, Mapping

from ml.integration.schemas.common_types import InputValidationResult
from ml.integration.schemas.validation_helpers import (
    check_provenance,
    extract_measurement_entry,
    normalize_unit_token,
    parse_finite_number,
)

PATIENT_HIGH_RISK_FEATURES: tuple[str, ...] = (
    "mother_age_years",
    "parity",
    "gravida",
    "anc_visits",
    "gestational_age_weeks",
)

_ACCEPTED_UNITS: dict[str, set[str]] = {
    "mother_age_years": {"years", "year", "yr", "yrs"},
    "parity": {"count", "births", ""},
    "gravida": {"count", "pregnancies", ""},
    "anc_visits": {"visits", "visit", "count", ""},
    "gestational_age_weeks": {"weeks", "week", "wks", "wk"},
}

_FIELD_RANGES: dict[str, tuple[float, float, bool]] = {
    # (min_val, max_val, must_be_integer)
    "mother_age_years": (10.0, 65.0, False),
    "parity": (0.0, 20.0, True),
    "gravida": (1.0, 25.0, True),
    "anc_visits": (0.0, 40.0, True),
    "gestational_age_weeks": (0.0, 45.0, False),
}


def validate_patient_high_risk_input(
    payload: Mapping[str, Any],
    units: Mapping[str, str] | None = None,
    *,
    allow_synthetic_demo: bool = False,
) -> InputValidationResult:
    """Validate and normalize antenatal inputs for Model 1.

    Note: `patient_id` is strictly an identifier and is never forwarded as a feature.
    Missing, unverified synthetic/pending (by default), non-numeric, invalid-unit,
    or obstetric-inconsistent (`parity > gravida`) inputs are rejected cleanly.
    """
    if not isinstance(payload, Mapping):
        return InputValidationResult(
            is_valid=False,
            status="invalid_input",
            validation_errors=["Input payload must be a mapping."],
        )

    missing_fields: list[str] = []
    unverified_fields: list[str] = []
    validation_errors: list[str] = []
    normalized: dict[str, float] = {}

    for field_name in PATIENT_HIGH_RISK_FEATURES:
        if field_name not in payload or payload.get(field_name) is None:
            missing_fields.append(field_name)
            continue

        raw_val, unit, meas_status, is_synthetic = extract_measurement_entry(
            payload, field_name, units
        )
        check_provenance(
            field_name, meas_status, is_synthetic, allow_synthetic_demo, unverified_fields
        )

        if raw_val is None:
            missing_fields.append(field_name)
            continue

        if unit is not None:
            unit_norm = normalize_unit_token(unit)
            if unit_norm not in _ACCEPTED_UNITS[field_name]:
                validation_errors.append(
                    f"Unsupported unit '{unit}' for {field_name}."
                )
                continue

        num_val = parse_finite_number(raw_val)
        if num_val is None:
            validation_errors.append(
                f"Field '{field_name}' must be a finite numeric value."
            )
            continue

        min_val, max_val, must_be_int = _FIELD_RANGES[field_name]
        if must_be_int and not num_val.is_integer():
            validation_errors.append(
                f"Field '{field_name}' must be a whole integer count."
            )
            continue

        if num_val < min_val or num_val > max_val:
            validation_errors.append(
                f"Field '{field_name}' ({num_val}) outside plausible range [{min_val}, {max_val}]."
            )
            continue

        normalized[field_name] = num_val

    if validation_errors:
        return InputValidationResult(
            is_valid=False,
            status="invalid_input",
            missing_fields=missing_fields,
            unverified_fields=unverified_fields,
            validation_errors=validation_errors,
        )

    if missing_fields or unverified_fields:
        return InputValidationResult(
            is_valid=False,
            status="incomplete_input",
            missing_fields=missing_fields,
            unverified_fields=unverified_fields,
            validation_errors=[],
        )

    if normalized["parity"] > normalized["gravida"]:
        return InputValidationResult(
            is_valid=False,
            status="invalid_input",
            validation_errors=[
                "Unsupported obstetric combination: parity cannot exceed gravida."
            ],
        )

    return InputValidationResult(
        is_valid=True,
        status="valid",
        normalized_features=normalized,
    )
