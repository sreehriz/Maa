"""Service B: Independent experimental Maternal Health Risk Classification Service (Model 2)."""

from __future__ import annotations

from typing import Any, Mapping

from ml.integration.schemas.common_types import InputValidationResult
from ml.integration.schemas.maternal_risk_schema import (
    MATERNAL_RISK_FEATURES,
    validate_maternal_risk_input,
)
from ml.integration.services.base_prediction_service import (
    BaseExperimentalPredictionService,
)
from ml.src.common.io_utils import MODELS_DIR


class MaternalRiskService(BaseExperimentalPredictionService):
    """Serves experimental vital-sign risk screening based strictly on Maternal Health Risk Data Set.csv."""

    service_name = "maternal_risk_classification_service"
    default_model_path = MODELS_DIR / "maternal_risk_level_model.joblib"
    default_metadata_path = MODELS_DIR / "maternal_risk_level_metadata.json"
    feature_order = MATERNAL_RISK_FEATURES
    limitations_notice = (
        "Experimental Random Forest screening candidate (5-fold training CV: "
        "accuracy 76.01%, macro-F1 68.98%, high-risk recall 78.09%, mid-risk recall 41.03%). "
        "Significant mid/low-risk overlap exists; not clinically validated."
    )

    def _validate(
        self,
        payload: Mapping[str, Any],
        units: Mapping[str, str] | None,
        allow_synthetic_demo: bool,
    ) -> InputValidationResult:
        return validate_maternal_risk_input(
            payload,
            units=units,
            allow_synthetic_demo=allow_synthetic_demo,
        )
