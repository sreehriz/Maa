"""Prediction & input-validation CLI/module for Model 1 (Patient High-Risk Prediction)."""

from __future__ import annotations

import argparse
import json
from typing import Any

import joblib
import pandas as pd

from ml.src.common.io_utils import MODELS_DIR
from ml.src.data_prep.audit_and_clean import PATIENT_FEATURES

CLINICAL_SAFETY_DISCLAIMER = (
    "Experimental ML screening result — requires review by a qualified healthcare professional."
)

# Sensible domain bounds for software validation (not clinical diagnosis rules)
FIELD_BOUNDS: dict[str, tuple[float, float, str]] = {
    "mother_age_years": (12.0, 60.0, "Maternal age (years)"),
    "parity": (0.0, 15.0, "Previous births (parity)"),
    "gravida": (0.0, 20.0, "Total pregnancies (gravida)"),
    "anc_visits": (0.0, 25.0, "Antenatal care visits count"),
    "gestational_age_weeks": (4.0, 44.0, "Gestational age (weeks)"),
}


def validate_patient_input(payload: dict[str, Any]) -> pd.DataFrame:
    """Validate sample input dictionary and convert into ordered 1-row DataFrame."""
    if not isinstance(payload, dict):
        raise ValueError("Input payload must be a dictionary of feature values.")

    if "patient_id" in payload:
        # Ignore or explicitly note identifier is never passed to the model
        pass

    clean_row: dict[str, float] = {}
    for field in PATIENT_FEATURES:
        if field not in payload or payload[field] is None:
            raise ValueError(f"Missing required predictor '{field}'.")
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

    return pd.DataFrame([clean_row], columns=PATIENT_FEATURES)


def load_patient_model(model_path=None):
    """Load saved preprocessing + classification joblib pipeline."""
    path = model_path or (MODELS_DIR / "patient_high_risk_model.joblib")
    if not path.exists():
        raise FileNotFoundError(f"Saved model artifact not found at {path}")
    return joblib.load(path)


def predict_patient_high_risk(payload: dict[str, Any], model=None) -> dict[str, Any]:
    """Validate input and return experimental high-risk prediction + probabilities."""
    X = validate_patient_input(payload)
    pipeline = model if model is not None else load_patient_model()

    pred = str(pipeline.predict(X)[0])
    probabilities: dict[str, float] = {}
    if hasattr(pipeline, "predict_proba"):
        probs = pipeline.predict_proba(X)[0]
        probabilities = {
            str(cls): round(float(p), 4)
            for cls, p in zip(pipeline.classes_, probs)
        }

    return {
        "model": "patient_high_risk_model",
        "predicted_class": pred,
        "class_probabilities": probabilities,
        "input_features": X.iloc[0].to_dict(),
        "is_synthetic_test_input": True,
        "safety_disclaimer": CLINICAL_SAFETY_DISCLAIMER,
    }


def _main() -> None:
    parser = argparse.ArgumentParser(
        description="Test prediction script for Patient High-Risk Prediction (synthetic demo inputs only)."
    )
    parser.add_argument("--mother_age_years", type=float, default=26)
    parser.add_argument("--parity", type=float, default=1)
    parser.add_argument("--gravida", type=float, default=2)
    parser.add_argument("--anc_visits", type=float, default=2)
    parser.add_argument("--gestational_age_weeks", type=float, default=38)
    args = parser.parse_args()

    result = predict_patient_high_risk(
        {
            "mother_age_years": args.mother_age_years,
            "parity": args.parity,
            "gravida": args.gravida,
            "anc_visits": args.anc_visits,
            "gestational_age_weeks": args.gestational_age_weeks,
        }
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    _main()
