"""Parameterized runtime runner shared by Mother's independent ML services.

Each concrete service isolates its own model binary, metadata JSON, schema
validator, feature order, dataset provenance, and limitations notice.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import joblib
import pandas as pd

from ml.integration.safety.clinical_safety_layer import ClinicalSafetyLayer
from ml.integration.schemas.common_types import (
    EXPERIMENTAL_STATUS,
    AccessActorContext,
    InputValidationResult,
    PredictionResponse,
)
from ml.integration.services.permissions import (
    build_redacted_audit_event,
    check_patient_access,
)
from ml.src.common.io_utils import load_json

ValidatorFn = Callable[..., InputValidationResult]


class BaseExperimentalPredictionService:
    """Shared execution lifecycle with strict model/schema isolation per subclass."""

    service_name: str
    default_model_path: Path
    default_metadata_path: Path
    feature_order: tuple[str, ...]
    limitations_notice: str

    def __init__(
        self,
        *,
        model_path: Path | None = None,
        metadata_path: Path | None = None,
        safety_layer: ClinicalSafetyLayer | None = None,
        cache_adapter: Any | None = None,
    ) -> None:
        self.model_path = Path(model_path or self.default_model_path)
        self.metadata_path = Path(metadata_path or self.default_metadata_path)
        self.safety_layer = safety_layer or ClinicalSafetyLayer()
        self.cache_adapter = cache_adapter
        self.audit_events: list[dict[str, Any]] = []

        self.metadata = load_json(self.metadata_path)
        self.pipeline = joblib.load(self.model_path)
        self._enforce_single_threaded_inference()

        self.model_name = str(self.metadata.get("model_name", self.service_name))
        self.dataset_source = str(self.metadata.get("dataset_file", "unknown"))
        algo = str(self.metadata.get("selected_algorithm", "Random Forest"))
        trained_at = str(self.metadata.get("training_date_utc", "unknown"))
        sha_prefix = str(self.metadata.get("dataset_sha256", ""))[:8]
        self.model_version = f"{algo}@{trained_at}#{sha_prefix}"

    def _enforce_single_threaded_inference(self) -> None:
        """Avoid Windows multiprocessing worker stalls inside loaded estimators."""
        named_steps = getattr(self.pipeline, "named_steps", None)
        if isinstance(named_steps, dict):
            clf = named_steps.get("classifier")
            if clf is not None and hasattr(clf, "n_jobs"):
                clf.n_jobs = 1
        elif hasattr(self.pipeline, "n_jobs"):
            self.pipeline.n_jobs = 1

    def _validate(
        self,
        payload: Mapping[str, Any],
        units: Mapping[str, str] | None,
        allow_synthetic_demo: bool,
    ) -> InputValidationResult:
        raise NotImplementedError

    def predict(
        self,
        *,
        patient_id: str,
        payload: Mapping[str, Any],
        actor: AccessActorContext | None,
        units: Mapping[str, str] | None = None,
        reported_danger_signs: Sequence[str] | None = None,
        allow_synthetic_demo: bool = False,
    ) -> PredictionResponse:
        """Authorize, validate inputs, execute model safely, and wrap safety checks."""
        now_utc = datetime.now(timezone.utc).isoformat()
        permitted, access_msg = check_patient_access(actor, patient_id)
        if not permitted:
            safety = self.safety_layer.evaluate(
                ml_predicted_label=None,
                reported_danger_signs=reported_danger_signs,
            )
            response = PredictionResponse(
                service_name=self.service_name,
                patient_id=patient_id,
                status="access_denied",
                model_name=self.model_name,
                model_version=self.model_version,
                dataset_source=self.dataset_source,
                validation_status=EXPERIMENTAL_STATUS,
                experimental_flag=True,
                validation=InputValidationResult(
                    is_valid=False,
                    status="invalid_input",
                    validation_errors=[access_msg],
                ),
                safety=safety,
                limitations_notice=self.limitations_notice,
                timestamp_utc=now_utc,
                sync_status="local-only",
            )
            self.audit_events.append(
                build_redacted_audit_event(
                    service_name=self.service_name,
                    actor=actor,
                    patient_id=patient_id,
                    status=response.status,
                    model_version=self.model_version,
                )
            )
            return response

        validation = self._validate(payload, units, allow_synthetic_demo)
        if not validation.is_valid:
            safety = self.safety_layer.evaluate(
                ml_predicted_label=None,
                reported_danger_signs=reported_danger_signs,
            )
            response = PredictionResponse(
                service_name=self.service_name,
                patient_id=patient_id,
                status=validation.status,
                model_name=self.model_name,
                model_version=self.model_version,
                dataset_source=self.dataset_source,
                validation_status=EXPERIMENTAL_STATUS,
                experimental_flag=True,
                validation=validation,
                safety=safety,
                limitations_notice=self.limitations_notice,
                timestamp_utc=now_utc,
                sync_status="local-only",
            )
            self.audit_events.append(
                build_redacted_audit_event(
                    service_name=self.service_name,
                    actor=actor,
                    patient_id=patient_id,
                    status=response.status,
                    model_version=self.model_version,
                )
            )
            return response

        feature_row = [
            [validation.normalized_features[col] for col in self.feature_order]
        ]
        frame = pd.DataFrame(feature_row, columns=list(self.feature_order))
        predicted_label = str(self.pipeline.predict(frame)[0])

        class_probabilities: dict[str, float] = {}
        if hasattr(self.pipeline, "predict_proba"):
            probs = self.pipeline.predict_proba(frame)[0]
            classes = getattr(self.pipeline, "classes_", ())
            class_probabilities = {
                str(cls): round(float(prob), 4)
                for cls, prob in zip(classes, probs)
            }

        safety = self.safety_layer.evaluate(
            ml_predicted_label=predicted_label,
            reported_danger_signs=reported_danger_signs,
        )

        response = PredictionResponse(
            service_name=self.service_name,
            patient_id=patient_id,
            status="experimental_prediction",
            model_name=self.model_name,
            model_version=self.model_version,
            dataset_source=self.dataset_source,
            validation_status=EXPERIMENTAL_STATUS,
            experimental_flag=True,
            predicted_label=predicted_label,
            class_probabilities=class_probabilities,
            validation=validation,
            safety=safety,
            limitations_notice=self.limitations_notice,
            timestamp_utc=now_utc,
            sync_status="local-only",
        )

        if self.cache_adapter is not None:
            self.cache_adapter.save_prediction(response)

        self.audit_events.append(
            build_redacted_audit_event(
                service_name=self.service_name,
                actor=actor,
                patient_id=patient_id,
                status=response.status,
                model_version=self.model_version,
            )
        )
        return response
