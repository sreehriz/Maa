"""Authorized clinical knowledge approval, modification, rejection & withdrawal workflow (Stage 4.3)."""

from __future__ import annotations

import threading
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from agent.app.knowledge.ingestion import KnowledgeGovernanceError
from agent.app.knowledge.knowledge_models import (
    ApprovedKnowledgeDocument,
    ClinicalReviewAuditEntry,
    ClinicalReviewDecisionRequest,
    ReviewStatus,
)
from agent.app.knowledge.retrieval import ApprovedKnowledgeRepository
from agent.app.safety.permission_gateway import TrustedActorIdentity


def _bump_version(current: str) -> str:
    """Increment trailing numeric segment cleanly (e.g., 2016.0 -> 2016.1, 1.0 -> 1.1)."""
    parts = current.strip().split(".")
    if parts and parts[-1].isdigit():
        parts[-1] = str(int(parts[-1]) + 1)
        return ".".join(parts)
    return f"{current.strip()}-rev1" if current.strip() else "1.1"


class ClinicalApprovalWorkflowService:
    """Human clinical governance state machine with immutable audit trail & server-side RBAC."""

    def __init__(self, repository: ApprovedKnowledgeRepository | None = None) -> None:
        self.repository = repository or ApprovedKnowledgeRepository()
        self._lock = threading.RLock()
        self._audit_log: list[ClinicalReviewAuditEntry] = []

    @staticmethod
    def _require_authorized_reviewer(identity: TrustedActorIdentity | None) -> TrustedActorIdentity:
        if identity is None:
            raise PermissionError("Authentication required for clinical governance actions.")
        if (
            identity.actor.role not in ("SUPERVISOR", "ADMIN")
            or not identity.supervisor_explicitly_authorized
        ):
            raise PermissionError(
                "Clinical governance requires explicit server-side clinical reviewer authorization "
                "(SUPERVISOR/ADMIN with explicit authorization claim)."
            )
        return identity

    @staticmethod
    def _is_placeholder_body(text: str) -> bool:
        lower = text.strip().lower()
        return (
            len(lower) < 40
            or "awaiting verified extraction" in lower
            or "awaiting clinician" in lower
            or "awaiting formal medical-board approval" in lower
        )

    def get_inventory(
        self,
        *,
        identity: TrustedActorIdentity | None,
        as_of_date: str | None = None,
    ) -> dict[str, Any]:
        """Return complete governance inventory, status counts, and audit log for authorized reviewers."""
        self._require_authorized_reviewer(identity)
        today_iso = as_of_date or datetime.now(timezone.utc).date().isoformat()

        with self._lock:
            docs = self.repository.list_documents()
            items: list[dict[str, Any]] = []
            counts: dict[str, int] = {}
            for d in docs:
                counts[d.review_status] = counts.get(d.review_status, 0) + 1
                is_expired = bool(d.review_due_date and d.review_due_date < today_iso)
                effective_active = (
                    d.review_status == "approved"
                    and not d.is_placeholder_pending_clinical_approval
                    and not is_expired
                    and (
                        d.document_kind != "clinical_protocol"
                        or bool((d.reviewed_by_clinician or "").strip())
                    )
                )
                items.append(
                    {
                        **d.model_dump(),
                        "is_expired": is_expired,
                        "effective_active_for_rag": effective_active,
                    }
                )
            return {
                "as_of_date": today_iso,
                "total_sources": len(items),
                "status_counts": counts,
                "items": items,
                "audit_trail": [entry.model_dump() for entry in self._audit_log],
            }

    def list_audit_trail(
        self,
        *,
        identity: TrustedActorIdentity | None,
    ) -> list[ClinicalReviewAuditEntry]:
        """Return immutable clinical approval audit trail cleanly."""
        self._require_authorized_reviewer(identity)
        with self._lock:
            return list(self._audit_log)

    def submit_review_decision(
        self,
        *,
        identity: TrustedActorIdentity | None,
        request: ClinicalReviewDecisionRequest,
        as_of_date: str | None = None,
    ) -> tuple[ApprovedKnowledgeDocument, ClinicalReviewAuditEntry]:
        """Apply human clinical reviewer decision atomically with audit trail."""
        actor_ctx = self._require_authorized_reviewer(identity)
        today = (
            datetime.fromisoformat(as_of_date).date()
            if as_of_date
            else datetime.now(timezone.utc).date()
        )
        today_iso = today.isoformat()
        now_utc = datetime.now(timezone.utc).isoformat()

        decision_map: dict[str, ReviewStatus] = {
            "approve": "approved",
            "reject": "rejected",
            "request_modifications": "modifications_requested",
            "withdraw": "withdrawn",
        }
        new_status = decision_map[request.decision]

        with self._lock:
            existing = self.repository.get_document(request.source_id)
            if existing is None:
                raise KeyError(f"Unknown knowledge source_id '{request.source_id}'.")

            next_content = (
                request.updated_content.strip()
                if request.updated_content is not None and request.updated_content.strip()
                else existing.content
            )
            reviewer_clean = request.clinician_reviewer.strip()
            if new_status == "approved":
                if existing.document_kind != "app_documentation" and self._is_placeholder_body(
                    next_content
                ):
                    raise KnowledgeGovernanceError(
                        "Cannot approve placeholder catalog text as clinical guidance. "
                        "Provide verified, non-placeholder educational/guideline content."
                    )
                if not reviewer_clean:
                    raise KnowledgeGovernanceError(
                        "Clinician reviewer name/registration is mandatory for approval."
                    )

            next_version = _bump_version(existing.version)
            next_due_date = (
                request.review_due_date
                or existing.review_due_date
                or (today + timedelta(days=180)).isoformat()
            )
            next_revision = (
                f"{now_utc} | {request.decision} ({existing.review_status} -> {new_status}) "
                f"v{existing.version} -> v{next_version} by {reviewer_clean}"
            )
            updated = existing.model_copy(
                update={
                    "content": next_content,
                    "version": next_version,
                    "review_status": new_status,
                    "is_placeholder_pending_clinical_approval": (new_status != "approved"),
                    "reviewed_by_clinician": reviewer_clean,
                    "approved_by": reviewer_clean if new_status == "approved" else existing.approved_by,
                    "last_reviewed_date": today_iso,
                    "review_due_date": next_due_date,
                    "review_notes": request.review_notes.strip(),
                    "revision_history": [*existing.revision_history, next_revision],
                }
            )
            self.repository.add_document(updated)

            audit_entry = ClinicalReviewAuditEntry(
                audit_id=f"CLN-AUD-{uuid.uuid4().hex[:10].upper()}",
                source_id=existing.source_id,
                decision=request.decision,
                previous_status=existing.review_status,
                new_status=new_status,
                previous_version=existing.version,
                new_version=next_version,
                clinician_reviewer=reviewer_clean,
                actor_id=actor_ctx.actor.actor_id,
                review_notes=request.review_notes.strip(),
                reviewed_at_utc=now_utc,
            )
            self._audit_log.append(audit_entry)
            return updated, audit_entry
