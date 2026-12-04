"""Prediction & input-validation CLI/module for Model 2 (Maternal Health Risk Classification)."""

from __future__ import annotations

import argparse
import json
from typing import Any

import joblib
import pandas as pd

from ml.src.common.io_utils import MODELS_DIR
from ml.src.data_prep.audit_and_clean import RISK_FEATURES

CLINICAL_SAFETY_DISCLAIMER = (
    "Experimental ML screening result — requires review by a qualified healthcare professional."
)

FIELD_BOUNDS: dict[str, tuple[float, float, str]] = {
    "Age": (10.0, 75.0, "Maternal Age (years)"),
    "SystolicBP": (60.0, 240.0, "Systolic Blood Pressure (mmHg)"),
    "DiastolicBP": (40.0, 150.0, "Diastolic Blood Pressure (mmHg)"),
    "BS": (2.0, 35.0, "Blood Sugar (source dataset scale, mmol/L)"),
    "BodyTemp": (94.0, 108.0, "Body Temperature (°F)"),
    "HeartRate": (35.0, 200.0, "Heart Rate (bpm)"),
}


def validate_risk_input(payload: dict[str, Any]) -> pd.DataFrame:
    """Validate vital-sign input dictionary and convert into ordered 1-row DataFrame."""
    if not isinstance(payload, dict):
        raise ValueError("Input payload must be a dictionary of feature values.")

    clean_row: dict[str, float] = {}
    for field in RISK_FEATURES:
        if field not in payload or payload[field] is None:
            raise ValueError(f"Missing required measurement '{field}'.")
        raw_val = payload[field]
        if isinstance(raw_val, bool) or not isinstance(raw_val, (int, float)):
            try:
                num_val = float(raw_val)
            except (TypeError, ValueError) as exc:
                raise ValueError(
                    f"Field '{field}' must be numeric; got {raw_val!r}."
                ) from exc
        else:
            num_val = float(raw_val)

        if pd.isna(num_val):
            raise ValueError(f"Field '{field}' cannot be NaN.")

        low, high, label = FIELD_BOUNDS[field]
        if not (low <= num_val <= high):
            raise ValueError(
                f"{label} ('{field}'={num_val}) is outside supported software range [{low}, {high}]."
            )
        clean_row[field] = num_val

    if clean_row["DiastolicBP"] >= clean_row["SystolicBP"]:
        raise ValueError(
            f"DiastolicBP ({clean_row['DiastolicBP']}) must be lower than SystolicBP ({clean_row['SystolicBP']})."
        )

    return pd.DataFrame([clean_row], columns=RISK_FEATURES)


def load_risk_model(model_path=None):
    """Load saved preprocessing + 3-class risk classification joblib pipeline."""
    path = model_path or (MODELS_DIR / "maternal_risk_level_model.joblib")
    if not path.exists():
        raise FileNotFoundError(f"Saved model artifact not found at {path}")
    return joblib.load(path)


def predict_maternal_risk_level(payload: dict[str, Any], model=None) -> dict[str, Any]:
    """Validate measurements and return experimental risk tier prediction + probabilities."""
    X = validate_risk_input(payload)
    pipeline = model if model is not None else load_risk_model()

    pred = str(pipeline.predict(X)[0])
    probabilities: dict[str, float] = {}
    if hasattr(pipeline, "predict_proba"):
        probs = pipeline.predict_proba(X)[0]
        probabilities = {
            str(cls): round(float(p), 4)
            for cls, p in zip(pipeline.classes_, probs)
        }

    return {
        "model": "maternal_risk_level_model",
        "predicted_class": pred,
        "class_probabilities": probabilities,
        "input_features": X.iloc[0].to_dict(),
        "is_synthetic_test_input": True,
        "safety_disclaimer": CLINICAL_SAFETY_DISCLAIMER,
    }


def _main() -> None:
    parser = argparse.ArgumentParser(
        description="Test prediction script for Maternal Health Risk Classification (synthetic demo inputs only)."
    )
    parser.add_argument("--Age", type=float, default=30)
    parser.add_argument("--SystolicBP", type=float, default=140)
    parser.add_argument("--DiastolicBP", type=float, default=90)
    parser.add_argument("--BS", type=float, default=15.0)
    parser.add_argument("--BodyTemp", type=float, default=98.0)
    parser.add_argument("--HeartRate", type=float, default=86)
    args = parser.parse_args()

    result = predict_maternal_risk_level(
        {
            "Age": args.Age,
            "SystolicBP": args.SystolicBP,
            "DiastolicBP": args.DiastolicBP,
            "BS": args.BS,
            "BodyTemp": args.BodyTemp,
            "HeartRate": args.HeartRate,
        }
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    _main()
