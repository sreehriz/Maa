"""Role-based access control and PII-free audit logging for ML services."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from ml.integration.schemas.common_types import AccessActorContext


def check_patient_access(
    actor: AccessActorContext | None,
    patient_id: str,
) -> tuple[bool, str]:
    """Enforce portal RBAC aligned with Mother frontend access rules."""
    if actor is None:
        return False, "Missing actor context; unauthorized ML scoring request denied."
    if not patient_id or not isinstance(patient_id, str):
        return False, "Invalid patient identifier."
    if not actor.can_access_patient(patient_id):
        return (
            False,
            f"Access denied: role '{actor.role}' ({actor.actor_id}) is not permitted "
            f"to access patient '{patient_id}'.",
        )
    return True, "authorized"


def build_redacted_audit_event(
    *,
    service_name: str,
    actor: AccessActorContext | None,
    patient_id: str,
    status: str,
    model_version: str,
) -> dict[str, Any]:
    """Build a non-PII audit event excluding names, phones, and raw vitals."""
    return {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "service_name": service_name,
        "actor_role": actor.role if actor else "UNKNOWN",
        "actor_id": actor.actor_id if actor else "UNKNOWN",
        "patient_id": patient_id,
        "status": status,
        "model_version": model_version,
    }
