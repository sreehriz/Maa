"""Strict unit-aware input schema for Model 2 (Maternal Health Risk Classification)."""

from __future__ import annotations

from typing import Any, Mapping

from ml.integration.schemas.common_types import InputValidationResult
from ml.integration.schemas.validation_helpers import (
    check_provenance,
    extract_measurement_entry,
    normalize_unit_token,
    parse_finite_number,
)

MATERNAL_RISK_FEATURES: tuple[str, ...] = (
    "Age",
    "SystolicBP",
    "DiastolicBP",
    "BS",
    "BodyTemp",
    "HeartRate",
)

_AGE_UNITS = {"years", "year", "yr", "yrs"}
_BP_UNITS = {"mmhg"}
_BS_MMOL_UNITS = {"mmol/l"}
_BS_MGDL_UNITS = {"mg/dl"}
_TEMP_F_UNITS = {"f", "degf", "fahrenheit"}
_TEMP_C_UNITS = {"c", "degc", "celsius"}
_HR_UNITS = {"bpm"}

MGDL_TO_MMOLL_DIVISOR = 18.0


def _convert_glucose(value: float, unit_norm: str, errors: list[str]) -> tuple[float | None, dict[str, Any] | None]:
    if unit_norm in _BS_MMOL_UNITS:
        if value > 40.0:
            errors.append(
                f"BS value {value} exceeds plausible mmol/L scale (possible mg/dL labeled as mmol/L)."
            )
            return None, None
        if value < 2.0 or value > 35.0:
            errors.append(f"BS value {value} mmol/L outside plausible range [2.0, 35.0].")
            return None, None
        return value, {"from_unit": "mmol/L", "to_unit": "mmol/L", "converted_value": value}

    if unit_norm in _BS_MGDL_UNITS:
        if value < 25.0:
            errors.append(
                f"BS value {value} is below plausible mg/dL scale (possible mmol/L labeled as mg/dL)."
            )
            return None, None
        if value < 36.0 or value > 630.0:
            errors.append(f"BS value {value} mg/dL outside plausible range [36.0, 630.0].")
            return None, None
        converted = round(value / MGDL_TO_MMOLL_DIVISOR, 4)
        return converted, {
            "from_unit": "mg/dL",
            "to_unit": "mmol/L",
            "original_value": value,
            "converted_value": converted,
        }

    errors.append(f"Unsupported unit for BS: expected 'mmol/L' or 'mg/dL', got '{unit_norm}'.")
    return None, None


def _convert_temperature(value: float, unit_norm: str, errors: list[str]) -> tuple[float | None, dict[str, Any] | None]:
    if unit_norm in _TEMP_F_UNITS:
        if value < 50.0:
            errors.append(
                f"BodyTemp value {value} is below plausible °F scale (possible °C labeled as °F)."
            )
            return None, None
        if value < 94.0 or value > 108.0:
            errors.append(f"BodyTemp value {value} °F outside plausible range [94.0, 108.0].")
            return None, None
        return value, {"from_unit": "F", "to_unit": "F", "converted_value": value}

    if unit_norm in _TEMP_C_UNITS:
        if value > 50.0:
            errors.append(
                f"BodyTemp value {value} exceeds plausible °C scale (possible °F labeled as °C)."
            )
            return None, None
        if value < 34.5 or value > 42.2:
            errors.append(f"BodyTemp value {value} °C outside plausible range [34.5, 42.2].")
            return None, None
        converted = round((value * 9.0 / 5.0) + 32.0, 2)
        return converted, {
            "from_unit": "C",
            "to_unit": "F",
            "original_value": value,
            "converted_value": converted,
        }

    errors.append(f"Unsupported unit for BodyTemp: expected 'F' or 'C', got '{unit_norm}'.")
    return None, None


def validate_maternal_risk_input(
    payload: Mapping[str, Any],
    units: Mapping[str, str] | None = None,
    *,
    allow_synthetic_demo: bool = False,
) -> InputValidationResult:
    """Validate and unit-convert clinical vitals for Model 2.

    Every measurement MUST declare an explicit unit (either inside `{value, unit}`
    or via the companion `units` map). `BS` is converted from `mg/dL` -> `mmol/L`
    and `BodyTemp` from `°C` -> `°F` to match `Maternal Health Risk Data Set.csv`.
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
    conversions: dict[str, dict[str, Any]] = {}

    for field_name in MATERNAL_RISK_FEATURES:
        if field_name not in payload or payload.get(field_name) is None:
            missing_fields.append(field_name)
            continue

        raw_val, raw_unit, meas_status, is_synthetic = extract_measurement_entry(
            payload, field_name, units
        )
        check_provenance(
            field_name, meas_status, is_synthetic, allow_synthetic_demo, unverified_fields
        )

        if raw_val is None:
            missing_fields.append(field_name)
            continue

        num_val = parse_finite_number(raw_val)
        if num_val is None:
            validation_errors.append(
                f"Field '{field_name}' must be a finite numeric value."
            )
            continue

        if not raw_unit:
            validation_errors.append(
                f"Explicit unit is required for '{field_name}' to prevent unit mismatch."
            )
            continue

        unit_norm = normalize_unit_token(raw_unit)

        if field_name == "Age":
            if unit_norm not in _AGE_UNITS:
                validation_errors.append(f"Unsupported unit '{raw_unit}' for Age; expected 'years'.")
                continue
            if num_val < 10.0 or num_val > 65.0:
                validation_errors.append(f"Age {num_val} outside plausible maternal range [10, 65].")
                continue
            normalized[field_name] = num_val

        elif field_name == "SystolicBP":
            if unit_norm not in _BP_UNITS:
                validation_errors.append(f"Unsupported unit '{raw_unit}' for SystolicBP; expected 'mmHg'.")
                continue
            if num_val < 50.0 or num_val > 260.0:
                validation_errors.append(f"SystolicBP {num_val} outside plausible range [50, 260] mmHg.")
                continue
            normalized[field_name] = num_val

        elif field_name == "DiastolicBP":
            if unit_norm not in _BP_UNITS:
                validation_errors.append(f"Unsupported unit '{raw_unit}' for DiastolicBP; expected 'mmHg'.")
                continue
            if num_val < 30.0 or num_val > 160.0:
                validation_errors.append(f"DiastolicBP {num_val} outside plausible range [30, 160] mmHg.")
                continue
            normalized[field_name] = num_val

        elif field_name == "BS":
            converted, conv_meta = _convert_glucose(num_val, unit_norm, validation_errors)
            if converted is None or conv_meta is None:
                continue
            normalized[field_name] = converted
            conversions[field_name] = conv_meta

        elif field_name == "BodyTemp":
            converted, conv_meta = _convert_temperature(num_val, unit_norm, validation_errors)
            if converted is None or conv_meta is None:
                continue
            normalized[field_name] = converted
            conversions[field_name] = conv_meta

        elif field_name == "HeartRate":
            if unit_norm not in _HR_UNITS:
                validation_errors.append(f"Unsupported unit '{raw_unit}' for HeartRate; expected 'bpm'.")
                continue
            if num_val < 35.0 or num_val > 220.0:
                validation_errors.append(
                    f"HeartRate {num_val} bpm outside plausible range [35, 220] bpm."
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
            unit_conversions=conversions,
        )

    if missing_fields or unverified_fields:
        return InputValidationResult(
            is_valid=False,
            status="incomplete_input",
            missing_fields=missing_fields,
            unverified_fields=unverified_fields,
            validation_errors=[],
            unit_conversions=conversions,
        )

    if normalized["DiastolicBP"] >= normalized["SystolicBP"]:
        return InputValidationResult(
            is_valid=False,
            status="invalid_input",
            validation_errors=[
                "Invalid blood pressure: DiastolicBP must be lower than SystolicBP."
            ],
            unit_conversions=conversions,
        )

    return InputValidationResult(
        is_valid=True,
        status="valid",
        normalized_features=normalized,
        unit_conversions=conversions,
    )
