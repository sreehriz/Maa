"""Shared contracts for Mother Phase 5A ML integration services."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Literal

ActorRole = Literal["MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"]
PredictionStatus = Literal[
    "experimental_prediction",
    "incomplete_input",
    "invalid_input",
    "access_denied",
]

EXPERIMENTAL_STATUS = "experimental_not_clinically_validated"
EXPERIMENTAL_DISCLAIMER = (
    "Experimental ML screening result — not clinically validated; "
    "requires review by a qualified healthcare professional."
)


@dataclass(frozen=True)
class AccessActorContext:
    """Caller identity and assigned scope mirroring Mother frontend RBAC."""

    role: ActorRole
    actor_id: str
    assigned_patient_ids: tuple[str, ...] = ()

    def can_access_patient(self, patient_id: str) -> bool:
        """Return whether the actor is permitted to score the target patient."""
        if not patient_id or not isinstance(patient_id, str):
            return False
        if self.role in ("SUPERVISOR", "ADMIN"):
            return True
        if self.role == "MOTHER":
            return self.actor_id == patient_id
        if self.role == "ASHA_WORKER":
            return patient_id in self.assigned_patient_ids
        return False


@dataclass(frozen=True)
class InputValidationResult:
    """Result of strict schema, unit, and data-provenance validation."""

    is_valid: bool
    status: Literal["valid", "incomplete_input", "invalid_input"]
    normalized_features: dict[str, float] = field(default_factory=dict)
    missing_fields: list[str] = field(default_factory=list)
    unverified_fields: list[str] = field(default_factory=list)
    validation_errors: list[str] = field(default_factory=list)
    unit_conversions: dict[str, dict[str, Any]] = field(default_factory=dict)


@dataclass(frozen=True)
class SafetyAssessment:
    """Non-diagnostic output from ClinicalSafetyLayer."""

    protocol_override_applied: bool
    triggered_danger_signs: list[str]
    clinical_guidance: str
    experimental_disclaimer: str
    diagnosis: None = None
    treatment_recommendation: None = None
    declares_patient_safe: Literal[False] = False
    requires_clinician_review: Literal[True] = True


@dataclass(frozen=True)
class PredictionResponse:
    """Standardized response envelope shared by independent ML services."""

    service_name: str
    patient_id: str
    status: PredictionStatus
    model_name: str
    model_version: str
    dataset_source: str
    validation_status: str
    experimental_flag: bool
    predicted_label: str | None = None
    class_probabilities: dict[str, float] = field(default_factory=dict)
    validation: InputValidationResult | None = None
    safety: SafetyAssessment | None = None
    limitations_notice: str = ""
    timestamp_utc: str = ""
    sync_status: Literal["local-only", "synced"] = "local-only"

    def to_dict(self) -> dict[str, Any]:
        """Serialize response into JSON-safe dictionary."""
        return asdict(self)
