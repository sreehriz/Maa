"""Abstract ApplicationDataAdapter interface with boundary RBAC enforcement."""

from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import date as date_cls, datetime, timedelta, timezone
from typing import Any, Sequence

from agent.app.data.models import (
    AntenatalVisitDTO,
    AppointmentDTO,
    AppointmentSlotDTO,
    DataAccessDeniedError,
    OfflinePatientSyncItem,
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
        patients: list[OfflinePatientSyncItem] = (),  # type: ignore[assignment]
        supervisor_explicitly_authorized: bool = False,
    ) -> SyncBatchResult:
        """Reconcile offline-created pending records safely without overwriting newer server data."""

    @abstractmethod
    def check_appointment_availability(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        preferred_date: str | None = None,
        days_ahead: int = 7,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[AppointmentSlotDTO]:
        """List unbooked clinic/sub-centre slots from verified schedule data."""

    @abstractmethod
    def schedule_appointment(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        date: str,
        appointment_time: str,
        appointment_type: str = "antenatal-checkup",
        location: str = "",
        notes: str = "",
        idempotency_key: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> AppointmentDTO:
        """Create and persist a verified appointment for an authorized patient."""

    @abstractmethod
    def reschedule_appointment(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        appointment_code: str,
        new_date: str,
        new_time: str | None = None,
        location: str | None = None,
        reason: str = "",
        supervisor_explicitly_authorized: bool = False,
    ) -> AppointmentDTO:
        """Reschedule an existing verified appointment belonging to the authorized patient."""

    @abstractmethod
    def cancel_appointment(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        appointment_code: str,
        reason: str = "",
        supervisor_explicitly_authorized: bool = False,
    ) -> AppointmentDTO:
        """Cancel a scheduled appointment cleanly while keeping audit trail."""

    @abstractmethod
    def generate_daily_task_summary(
        self,
        *,
        actor: AccessActorContext,
        include_routine: bool = False,
        supervisor_explicitly_authorized: bool = False,
    ) -> dict[str, Any]:
        """Aggregate prioritized daily tasks for an ASHA worker or authorized supervisor."""

    @abstractmethod
    def update_patient_record_notes(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        next_visit: str | None = None,
        care_status: str | None = None,
        coordination_note: str = "",
        expected_version: int | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> PatientRecordDTO:
        """Update permitted ASHA coordination fields on an assigned patient record."""


_DEFAULT_CLINIC_TIMES = ("09:30 AM", "11:00 AM", "02:30 PM", "04:00 PM")


def build_verified_clinic_slots(
    *,
    location: str,
    booked_appointments: Sequence[AppointmentDTO],
    preferred_date: str | None = None,
    days_ahead: int = 7,
    today: date_cls | None = None,
) -> list[AppointmentSlotDTO]:
    """Derive open clinic appointment slots excluding already-booked (date, time) pairs."""
    ref_today = today or datetime.now(timezone.utc).date()
    start_day = ref_today + timedelta(days=1)
    if preferred_date:
        try:
            parsed = date_cls.fromisoformat(preferred_date.strip())
            if parsed >= ref_today:
                start_day = parsed
        except ValueError:
            pass

    occupied: set[tuple[str, str]] = set()
    for apt in booked_appointments:
        if apt.status == "cancelled":
            continue
        t_val = (apt.appointment_time or "10:00 AM").strip().upper()
        occupied.add((apt.date, t_val))

    clean_loc = location.strip() or "Rampur Sub-Centre"
    slots: list[AppointmentSlotDTO] = []
    span = max(1, min(14, days_ahead))
    for offset in range(span):
        day = start_day + timedelta(days=offset)
        # Skip Sundays cleanly for routine clinic scheduling
        if day.weekday() == 6:
            continue
        day_iso = day.isoformat()
        for idx, slot_time in enumerate(_DEFAULT_CLINIC_TIMES):
            if (day_iso, slot_time.upper()) in occupied:
                continue
            slots.append(
                AppointmentSlotDTO(
                    slot_id=f"SLOT-{day_iso.replace('-', '')}-{idx + 1}",
                    date=day_iso,
                    appointment_time=slot_time,
                    location=clean_loc,
                    appointment_type="antenatal-checkup",
                    available=True,
                )
            )
            if len(slots) >= 6:
                return slots
    return slots


def assemble_daily_task_summary(
    *,
    patients: Sequence[PatientRecordDTO],
    appointments_by_pid: dict[str, list[AppointmentDTO]],
    reminders_by_pid: dict[str, list[ReminderDTO]],
    today_iso: str | None = None,
    include_routine: bool = False,
) -> dict[str, Any]:
    """Organize ASHA daily/weekly cohort work strictly by priority and earliest date."""
    today_str = today_iso or datetime.now(timezone.utc).date().isoformat()
    week_end = (date_cls.fromisoformat(today_str) + timedelta(days=7)).isoformat()

    overdue: list[dict[str, Any]] = []
    upcoming: list[dict[str, Any]] = []
    priority_followups: list[dict[str, Any]] = []
    pending_reminders: list[dict[str, Any]] = []

    status_rank = {"flagged": 0, "follow-up": 1, "routine": 2}
    sorted_patients = sorted(
        patients,
        key=lambda p: (status_rank.get(p.care_status, 3), p.next_visit or "9999-12-31"),
    )

    for pat in sorted_patients:
        if pat.care_status in ("flagged", "follow-up") or include_routine:
            priority_followups.append(
                {
                    "patient_id": pat.patient_id,
                    "full_name": pat.full_name,
                    "village": pat.village,
                    "gestational_week": pat.gestational_week,
                    "care_status": pat.care_status,
                    "next_visit": pat.next_visit,
                    "priority": "high" if pat.care_status == "flagged" else "medium",
                }
            )
        for apt in appointments_by_pid.get(pat.patient_id, ()):
            if apt.status == "cancelled" or apt.status == "completed":
                continue
            entry = {
                "appointment_code": apt.appointment_code,
                "patient_id": pat.patient_id,
                "full_name": pat.full_name,
                "date": apt.date,
                "appointment_time": apt.appointment_time,
                "location": apt.location,
                "care_status": pat.care_status,
            }
            if apt.date < today_str:
                overdue.append(entry)
            elif apt.date <= week_end:
                upcoming.append(entry)
        for rem in reminders_by_pid.get(pat.patient_id, ()):
            if rem.status in ("scheduled", "pending"):
                pending_reminders.append(
                    {
                        "reminder_id": rem.reminder_id,
                        "patient_id": pat.patient_id,
                        "full_name": pat.full_name,
                        "title": rem.title,
                        "due_date": rem.due_date,
                        "status": rem.status,
                    }
                )

    overdue.sort(key=lambda x: x["date"])
    upcoming.sort(key=lambda x: x["date"])
    pending_reminders.sort(key=lambda x: x["due_date"])

    return {
        "summary_date": today_str,
        "assigned_cohort_count": len(patients),
        "overdue_count": len(overdue),
        "upcoming_week_count": len(upcoming),
        "priority_followup_count": len(priority_followups),
        "pending_reminder_count": len(pending_reminders),
        "overdue_appointments": overdue[:12],
        "upcoming_appointments": upcoming[:12],
        "priority_followups": priority_followups[:12],
        "pending_reminders": pending_reminders[:12],
    }
