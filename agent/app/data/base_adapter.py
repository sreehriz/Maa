"""Abstract ApplicationDataAdapter interface with boundary RBAC enforcement."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from agent.app.data.models import (
    AntenatalVisitDTO,
    AppointmentDTO,
    DataAccessDeniedError,
    OfflineReminderSyncItem,
    OfflineVisitSyncItem,
    PatientRecordDTO,
    ReferralDraftDTO,
    ReminderDTO,
    SyncBatchResult,
    SyncStatus,
)
from ml.integration.schemas.common_types import AccessActorContext
from ml.integration.services.permissions import check_patient_access


class ApplicationDataAdapter(ABC):
    """Provider-independent persistence boundary unifying tool data access & RBAC."""

    adapter_kind: str = "abstract"

    @staticmethod
    def authorize_patient_access(
        *,
        actor: AccessActorContext,
        patient_id: str,
        supervisor_explicitly_authorized: bool = False,
        record_assigned_asha_id: str | None = None,
    ) -> str:
        """Enforce patient-level ownership/assignment at the data boundary itself."""
        clean_pid = patient_id.strip().upper()
        if not clean_pid:
            raise DataAccessDeniedError("Target patient identifier is required.")

        if actor.role in ("SUPERVISOR", "ADMIN"):
            if not supervisor_explicitly_authorized:
                raise DataAccessDeniedError(
                    "Access denied: explicit supervisor authorization is required at the data boundary."
                )
            return clean_pid

        allowed, reason = check_patient_access(actor, clean_pid)
        if not allowed:
            raise DataAccessDeniedError(reason)

        # Defense-in-depth: even if cohort metadata is cached on token, re-verify live record assignment.
        if (
            actor.role == "ASHA_WORKER"
            and record_assigned_asha_id is not None
            and record_assigned_asha_id.strip().upper() != actor.actor_id.strip().upper()
        ):
            raise DataAccessDeniedError(
                f"Access denied: Patient {clean_pid} is currently assigned to another ASHA worker."
            )
        return clean_pid

    @staticmethod
    def compute_missing_fields(
        patient: PatientRecordDTO,
        visits: list[AntenatalVisitDTO],
    ) -> list[str]:
        """Compute exact unrecorded profile & clinical visit fields without inventing values."""
        missing: list[str] = []
        if not patient.full_name.strip():
            missing.append("full_name")
        if not patient.village.strip():
            missing.append("village")
        if patient.gestational_week is None:
            missing.append("gestational_week")
        if not patient.trimester:
            missing.append("trimester")
        if not patient.edd:
            missing.append("edd")
        if not patient.next_visit.strip() or patient.next_visit == "Pending":
            missing.append("next_visit")

        if not visits:
            missing.append("antenatal_visit_records")
        else:
            latest = sorted(visits, key=lambda v: v.visit_date, reverse=True)[0]
            if latest.systolic_bp is None or latest.diastolic_bp is None:
                missing.append("latest_visit_bp")
            if latest.weight_kg is None:
                missing.append("latest_visit_weight_kg")
        return missing

    @abstractmethod
    def get_patient_profile(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        supervisor_explicitly_authorized: bool = False,
    ) -> tuple[PatientRecordDTO | None, list[str]]:
        """Return permitted patient profile and missing_fields list."""

    @abstractmethod
    def search_assigned_mothers(
        self,
        *,
        actor: AccessActorContext,
        query: str = "",
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[PatientRecordDTO]:
        """Return mothers strictly within caller's authorized scope."""

    @abstractmethod
    def identify_pending_followups(
        self,
        *,
        actor: AccessActorContext,
        include_routine: bool = False,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[PatientRecordDTO]:
        """Return authorized mothers flagged or pending follow-up."""

    @abstractmethod
    def list_appointments(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[AppointmentDTO]:
        """List authorized appointments for one mother."""

    @abstractmethod
    def list_antenatal_visits(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        limit: int = 5,
        supervisor_explicitly_authorized: bool = False,
    ) -> tuple[int, list[AntenatalVisitDTO]]:
        """Return total visit count and newest visits up to limit for one authorized mother."""

    @abstractmethod
    def create_reminder(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        title: str,
        due_date: str,
        notes: str = "",
        idempotency_key: str | None = None,
        sync_status: SyncStatus = "local-only",
        supervisor_explicitly_authorized: bool = False,
    ) -> ReminderDTO:
        """Persist non-duplicate reminder strictly for an authorized mother."""

    @abstractmethod
    def list_reminders(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[ReminderDTO]:
        """List reminders strictly within authorized patient scope."""

    @abstractmethod
    def update_reminder(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        reminder_id: str,
        status: str | None = None,
        due_date: str | None = None,
        title: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> ReminderDTO:
        """Update permitted reminder status/date/title within authorized scope."""

    @abstractmethod
    def create_referral_draft(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        protocol_trigger: str,
        urgency: str = "priority",
        summary_notes: str = "",
        destination_facility: str = "Nearest Primary Health Centre (PHC)",
        idempotency_key: str | None = None,
        sync_status: SyncStatus = "local-only",
        supervisor_explicitly_authorized: bool = False,
    ) -> ReferralDraftDTO:
        """Persist confirmed protocol-based non-diagnostic referral draft (ASHA/supervisor only)."""

    @abstractmethod
    def build_community_outreach_summary(
        self,
        *,
        actor: AccessActorContext,
        topic: str,
        target_date: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> dict[str, Any]:
        """Generate anonymized cohort follow-up counts and educational outreach schedule."""

    @abstractmethod
    def record_antenatal_visit(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        visit_date: str,
        visit_type: str,
        systolic_bp: int | None = None,
        diastolic_bp: int | None = None,
        weight_kg: float | None = None,
        observations: str = "",
        idempotency_key: str | None = None,
        sync_status: SyncStatus = "local-only",
        supervisor_explicitly_authorized: bool = False,
    ) -> AntenatalVisitDTO:
        """Persist validated, non-duplicate ANC visit for an authorized mother."""

    @abstractmethod
    def queue_asha_connection(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        topic: str,
        urgency: str = "routine",
        supervisor_explicitly_authorized: bool = False,
    ) -> dict[str, Any]:
        """Record an ASHA follow-up connection request after external confirmation."""

    @abstractmethod
    def record_escalation_event(
        self,
        *,
        conversation_id: str,
        actor_role: str,
        actor_id: str,
        signs_count: int,
    ) -> None:
        """Record redacted danger-sign escalation event."""

    @abstractmethod
    def sync_offline_records(
        self,
        *,
        actor: AccessActorContext,
        visits: list[OfflineVisitSyncItem] = (),  # type: ignore[assignment]
        reminders: list[OfflineReminderSyncItem] = (),  # type: ignore[assignment]
        supervisor_explicitly_authorized: bool = False,
    ) -> SyncBatchResult:
        """Reconcile offline-created pending records safely without overwriting newer server data."""
