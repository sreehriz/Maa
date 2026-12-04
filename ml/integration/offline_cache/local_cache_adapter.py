"""Offline-first local cache adapter storing experimental ML screening results separately."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from ml.integration.schemas.common_types import AccessActorContext, PredictionResponse
from ml.integration.services.permissions import check_patient_access


class OfflinePredictionCache:
    """Stores experimental ML results apart from core clinical measurement stores.

    Every entry carries model version, timestamp, experimental flag, and an
    honest `local-only` sync status until an approved backend sync exists.
    """

    def __init__(self, cache_path: Path) -> None:
        self.cache_path = Path(cache_path)
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.cache_path.exists():
            self._write_records([])

    def _read_records(self) -> list[dict[str, Any]]:
        with self.cache_path.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, list) else []

    def _write_records(self, records: list[dict[str, Any]]) -> None:
        with self.cache_path.open("w", encoding="utf-8") as handle:
            json.dump(records, handle, indent=2)

    def save_prediction(self, response: PredictionResponse) -> dict[str, Any]:
        """Persist only completed experimental screening outputs with local-only state."""
        if response.status != "experimental_prediction":
            raise ValueError(
                f"Refusing to cache non-prediction response status '{response.status}'."
            )

        record = {
            "patient_id": response.patient_id,
            "service_name": response.service_name,
            "model_name": response.model_name,
            "model_version": response.model_version,
            "dataset_source": response.dataset_source,
            "validation_status": response.validation_status,
            "experimental_flag": True,
            "predicted_label": response.predicted_label,
            "class_probabilities": response.class_probabilities,
            "protocol_override_applied": (
                response.safety.protocol_override_applied
                if response.safety
                else False
            ),
            "requires_clinician_review": True,
            "declares_patient_safe": False,
            "timestamp_utc": response.timestamp_utc,
            "sync_status": "local-only",
        }
        records = self._read_records()
        records.append(record)
        self._write_records(records)
        return record

    def get_predictions_for_patient(
        self,
        patient_id: str,
        actor: AccessActorContext | None,
    ) -> list[dict[str, Any]]:
        """Retrieve cached screening records only if caller RBAC permits access."""
        permitted, reason = check_patient_access(actor, patient_id)
        if not permitted:
            raise PermissionError(reason)
        return [
            rec for rec in self._read_records() if rec.get("patient_id") == patient_id
        ]
