"""Service A: Independent experimental Patient High-Risk Prediction Service (Model 1)."""

from __future__ import annotations

from typing import Any, Mapping

from ml.integration.schemas.common_types import InputValidationResult
from ml.integration.schemas.patient_high_risk_schema import (
    PATIENT_HIGH_RISK_FEATURES,
    validate_patient_high_risk_input,
)
from ml.integration.services.base_prediction_service import (
    BaseExperimentalPredictionService,
)
from ml.src.common.io_utils import MODELS_DIR


class PatientHighRiskService(BaseExperimentalPredictionService):
    """Serves experimental high-risk screening based strictly on `maternal_dataset.csv`."""

    service_name = "patient_high_risk_service"
    default_model_path = MODELS_DIR / "patient_high_risk_model.joblib"
    default_metadata_path = MODELS_DIR / "patient_high_risk_metadata.json"
    feature_order = PATIENT_HIGH_RISK_FEATURES
    limitations_notice = (
        "Experimental screening model trained on synthetic demographic/ANC dataset "
        "(maternal_dataset.csv; outputs Yes/No). Not clinically validated."
    )

    def _validate(
        self,
        payload: Mapping[str, Any],
        units: Mapping[str, str] | None,
        allow_synthetic_demo: bool,
    ) -> InputValidationResult:
        return validate_patient_high_risk_input(
            payload,
            units=units,
            allow_synthetic_demo=allow_synthetic_demo,
        )
