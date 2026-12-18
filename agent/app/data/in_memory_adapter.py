"""In-memory ApplicationDataAdapter wrapping Stage1ApplicationDataStore cleanly."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Sequence

from agent.app.data.base_adapter import (
    ApplicationDataAdapter,
    assemble_daily_task_summary,
    build_verified_clinic_slots,
)
from agent.app.data.models import (
    AntenatalVisitDTO,
    AppointmentDTO,
    AppointmentSlotDTO,
    DataAccessDeniedError,
    DataConflictError,
    DuplicateSubmissionError,
    OfflinePatientSyncItem,
    OfflineReminderSyncItem,
    OfflineVisitSyncItem,
    PatientRecordDTO,
    ReferralDraftDTO,
    ReminderDTO,
    SyncBatchResult,
    SyncItemOutcome,
    SyncStatus,
)
from agent.app.tools.base_tool import Stage1ApplicationDataStore
from ml.integration.schemas.common_types import AccessActorContext


class InMemoryApplicationDataAdapter(ApplicationDataAdapter):
    """Backward-compatible Stage 1 adapter backed by Stage1ApplicationDataStore."""

    adapter_kind = "in_memory"

    def __init__(self, store: Stage1ApplicationDataStore | None = None) -> None:
        self.store = store or Stage1ApplicationDataStore()

    def _to_patient_dto(self, pid: str, rec: dict[str, Any]) -> PatientRecordDTO:
        return PatientRecordDTO(
            patient_id=pid,
            full_name=str(rec.get("full_name", pid)),
            village=str(rec.get("village", "")),
            gestational_week=rec.get("gestational_week"),
            trimester=rec.get("trimester"),
            edd=rec.get("edd"),
            assigned_asha_id=str(rec.get("assigned_asha_id", "")),
            care_status=str(rec.get("status", "routine")),
            next_visit=str(rec.get("next_visit", "Pending")),
            record_status="archived" if rec.get("record_status") == "archived" else "active",
            updated_at_utc=str(rec.get("updated_at_utc", "")),
            version=int(rec.get("version", 1)),
            sync_status=rec.get("sync_status", "local-only"),
            is_synthetic_demo=bool(rec.get("is_synthetic_demo", False)),
            age_years=rec.get("age_years"),
            parity=rec.get("parity"),
            gravida=rec.get("gravida"),
            anc_visits_count=rec.get("anc_visits_count"),
            systolic_bp=rec.get("systolic_bp"),
            diastolic_bp=rec.get("diastolic_bp"),
            blood_sugar_mmol=rec.get("blood_sugar_mmol"),
            body_temp_f=rec.get("body_temp_f"),
            heart_rate_bpm=rec.get("heart_rate_bpm"),
            haemoglobin_g_dl=rec.get("haemoglobin_g_dl"),
            last_measured_at_utc=rec.get("last_measured_at_utc"),
            warning_indicators=list(rec.get("warning_indicators") or []),
            measurements_are_synthetic=bool(rec.get("measurements_are_synthetic", False)),
        )

    def _to_visit_dto(self, raw: dict[str, Any]) -> AntenatalVisitDTO:
        return AntenatalVisitDTO(
            visit_id=str(raw.get("visit_id", "")),
            patient_id=str(raw.get("patient_id", "")),
            visit_date=str(raw.get("visit_date", "")),
            visit_type=str(raw.get("visit_type", "other")),
            visit_location=str(raw.get("visit_location", "")),
            recorded_by=str(raw.get("recorded_by", "")),
            systolic_bp=raw.get("systolic_bp"),
            diastolic_bp=raw.get("diastolic_bp"),
            weight_kg=raw.get("weight_kg"),
            haemoglobin_g_dl=raw.get("haemoglobin_g_dl"),
            observations=str(raw.get("observations", "")),
            created_at_utc=str(raw.get("created_at_utc", "")),
            updated_at_utc=str(raw.get("updated_at_utc", raw.get("created_at_utc", ""))),
            version=int(raw.get("version", 1)),
            sync_status=raw.get("sync_status", "local-only"),
            idempotency_key=raw.get("idempotency_key"),
        )

    def get_patient_profile(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        supervisor_explicitly_authorized: bool = False,
    ) -> tuple[PatientRecordDTO | None, list[str]]:
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )
        raw = self.store.patients.get(clean_pid)
        if not raw:
            return None, []

        # Re-check record-level assignment even for ASHA cohort queries
        self.authorize_patient_access(
            actor=actor,
            patient_id=clean_pid,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw.get("assigned_asha_id"),
        )
        dto = self._to_patient_dto(clean_pid, raw)
        visits = [
            self._to_visit_dto(v)
            for v in self.store.visits
            if str(v.get("patient_id", "")).upper() == clean_pid
        ]
        return dto, self.compute_missing_fields(dto, visits)

    def search_assigned_mothers(
        self,
        *,
        actor: AccessActorContext,
        query: str = "",
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[PatientRecordDTO]:
        if actor.role == "MOTHER":
            dto, _ = self.get_patient_profile(
                actor=actor,
                patient_id=actor.actor_id,
                supervisor_explicitly_authorized=False,
            )
            return [dto] if dto else []

        if actor.role in ("SUPERVISOR", "ADMIN") and not supervisor_explicitly_authorized:
            raise DataAccessDeniedError(
                "Supervisor access requires explicit authorization."
            )

        q = query.strip().lower()
        results: list[PatientRecordDTO] = []
        for pid, rec in self.store.patients.items():
            if rec.get("record_status") == "archived":
                continue
            if actor.role == "ASHA_WORKER":
                if pid not in actor.assigned_patient_ids:
                    continue
                assigned = str(rec.get("assigned_asha_id", "")).strip().upper()
                if assigned and assigned != actor.actor_id.strip().upper():
                    continue
            if status_filter and rec.get("status") != status_filter:
                continue
            if (
                q
                and q not in pid.lower()
                and q not in str(rec.get("full_name", "")).lower()
                and q not in str(rec.get("village", "")).lower()
            ):
                continue
            results.append(self._to_patient_dto(pid, rec))
        return results[:20]

    def identify_pending_followups(
        self,
        *,
        actor: AccessActorContext,
        include_routine: bool = False,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[PatientRecordDTO]:
        cohort = self.search_assigned_mothers(
            actor=actor,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )
        due = [
            p
            for p in cohort
            if p.care_status in ("flagged", "follow-up") or include_routine
        ]
        return due[:25]

    def list_appointments(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[AppointmentDTO]:
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        matches = [
            AppointmentDTO(
                appointment_code=str(apt.get("appointment_code", "")),
                patient_id=clean_pid,
                date=str(apt.get("date", "")),
                appointment_time=apt.get("appointment_time"),
                appointment_type=str(apt.get("appointment_type", "antenatal-checkup")),
                location=str(apt.get("location", "")),
                assigned_asha_id=str(apt.get("assigned_asha_id", "")),
                status=str(apt.get("status", "scheduled")),
                notes=apt.get("notes"),
                updated_at_utc=str(apt.get("updated_at_utc", "")),
                sync_status=apt.get("sync_status", "local-only"),
            )
            for apt in self.store.appointments
            if str(apt.get("patient_id", "")).upper() == clean_pid
            and (not status_filter or apt.get("status") == status_filter)
        ]
        matches.sort(key=lambda item: item.date)
        return matches[:20]

    def list_antenatal_visits(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        limit: int = 5,
        supervisor_explicitly_authorized: bool = False,
    ) -> tuple[int, list[AntenatalVisitDTO]]:
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        visits = [
            self._to_visit_dto(v)
            for v in self.store.visits
            if str(v.get("patient_id", "")).upper() == clean_pid
        ]
        visits.sort(key=lambda item: item.visit_date, reverse=True)
        return len(visits), visits[:limit]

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
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        clean_title = title.strip()
        norm_title = clean_title.lower()

        for existing in self.store.reminders:
            if idempotency_key and existing.get("idempotency_key") == idempotency_key:
                raise DuplicateSubmissionError("Duplicate reminder submission detected (idempotency match).")
            if (
                str(existing.get("patient_id", "")).upper() == clean_pid
                and str(existing.get("title", "")).strip().lower() == norm_title
                and str(existing.get("due_date", "")) == due_date
            ):
                raise DuplicateSubmissionError(
                    f"A reminder titled '{clean_title}' for {due_date} already exists."
                )

        rem_id = f"REM-{len(self.store.reminders) + 1:04d}"
        now_iso = datetime.now(timezone.utc).isoformat()
        rec = {
            "reminder_id": rem_id,
            "patient_id": clean_pid,
            "title": clean_title,
            "due_date": due_date,
            "notes": notes.strip(),
            "created_by": actor.actor_id,
            "created_at_utc": now_iso,
            "updated_at_utc": now_iso,
            "status": "scheduled",
            "sync_status": sync_status,
            "idempotency_key": idempotency_key,
        }
        self.store.reminders.append(rec)
        return ReminderDTO.model_validate(rec)

    def list_reminders(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[ReminderDTO]:
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        items = [
            ReminderDTO.model_validate(r)
            for r in self.store.reminders
            if str(r.get("patient_id", "")).upper() == clean_pid
            and (not status_filter or r.get("status") == status_filter)
        ]
        items.sort(key=lambda item: item.due_date)
        return items[:25]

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
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        target_id = reminder_id.strip().upper()
        for existing in self.store.reminders:
            if (
                str(existing.get("reminder_id", "")).upper() == target_id
                and str(existing.get("patient_id", "")).upper() == clean_pid
            ):
                if status:
                    existing["status"] = status.strip().lower()
                if due_date:
                    existing["due_date"] = due_date.strip()
                if title and title.strip():
                    existing["title"] = title.strip()
                existing["updated_at_utc"] = datetime.now(timezone.utc).isoformat()
                return ReminderDTO.model_validate(existing)
        raise ValueError(f"Reminder '{target_id}' was not found for this permitted account.")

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
        if actor.role == "MOTHER":
            raise DataAccessDeniedError(
                "Mother accounts cannot directly create clinical facility referral records."
            )
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        clean_trigger = protocol_trigger.strip()
        for existing in self.store.referrals:
            if idempotency_key and existing.get("idempotency_key") == idempotency_key:
                raise DuplicateSubmissionError("Duplicate referral draft prevented (idempotency match).")
            if (
                str(existing.get("patient_id", "")).upper() == clean_pid
                and str(existing.get("protocol_trigger", "")).strip().lower() == clean_trigger.lower()
                and existing.get("status") == "pending_clinician_review"
            ):
                raise DuplicateSubmissionError(
                    f"An open referral draft for {clean_pid} with trigger '{clean_trigger}' already exists."
                )
        ref_id = f"REF-{len(self.store.referrals) + 1:04d}"
        rec = {
            "referral_id": ref_id,
            "patient_id": clean_pid,
            "prepared_by": actor.actor_id,
            "protocol_trigger": clean_trigger,
            "urgency": urgency,
            "summary_notes": summary_notes.strip(),
            "destination_facility": destination_facility.strip() or "Nearest Primary Health Centre (PHC)",
            "status": "pending_clinician_review",
            "created_at_utc": datetime.now(timezone.utc).isoformat(),
            "sync_status": sync_status,
            "idempotency_key": idempotency_key,
        }
        self.store.referrals.append(rec)
        return ReferralDraftDTO.model_validate(rec)

    def build_community_outreach_summary(
        self,
        *,
        actor: AccessActorContext,
        topic: str,
        target_date: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> dict[str, Any]:
        if actor.role == "MOTHER":
            raise DataAccessDeniedError(
                "Community outreach schedules are restricted to ASHA and authorized supervisor roles."
            )
        cohort = self.search_assigned_mothers(
            actor=actor,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )
        flagged_count = sum(1 for p in cohort if p.care_status in ("flagged", "follow-up"))
        return {
            "topic": topic.strip(),
            "target_date": target_date or "upcoming_session",
            "assigned_cohort_count": len(cohort),
            "priority_followup_count": flagged_count,
            "non_pii_announcement_draft": (
                f"Community maternal health session on {topic.strip()} "
                f"({len(cohort)} assigned households in outreach roster; {flagged_count} flagged for ASHA follow-up)."
            ),
        }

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
        if actor.role == "MOTHER":
            raise DataAccessDeniedError(
                "Mother accounts cannot directly record clinical antenatal visits."
            )
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        if systolic_bp is not None and diastolic_bp is not None and diastolic_bp >= systolic_bp:
            raise ValueError("Invalid BP: diastolic_bp must be lower than systolic_bp.")

        for existing in self.store.visits:
            if idempotency_key and existing.get("idempotency_key") == idempotency_key:
                raise DuplicateSubmissionError("Duplicate antenatal visit submission detected (idempotency match).")
            if (
                str(existing.get("patient_id", "")).upper() == clean_pid
                and str(existing.get("visit_date", "")) == visit_date
                and str(existing.get("visit_type", "")) == visit_type
                and existing.get("systolic_bp") == systolic_bp
                and existing.get("diastolic_bp") == diastolic_bp
                and existing.get("weight_kg") == weight_kg
            ):
                raise DuplicateSubmissionError(
                    f"An identical {visit_type} visit on {visit_date} is already recorded for {clean_pid}."
                )

        visit_id = f"VIS-{len(self.store.visits) + 1:04d}"
        now_iso = datetime.now(timezone.utc).isoformat()
        record = {
            "visit_id": visit_id,
            "patient_id": clean_pid,
            "visit_date": visit_date,
            "visit_type": visit_type,
            "systolic_bp": systolic_bp,
            "diastolic_bp": diastolic_bp,
            "weight_kg": weight_kg,
            "observations": observations.strip(),
            "recorded_by": actor.actor_id,
            "created_at_utc": now_iso,
            "updated_at_utc": now_iso,
            "version": 1,
            "sync_status": sync_status,
            "idempotency_key": idempotency_key,
        }
        self.store.visits.append(record)
        return self._to_visit_dto(record)

    def queue_asha_connection(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        topic: str,
        urgency: str = "routine",
        supervisor_explicitly_authorized: bool = False,
    ) -> dict[str, Any]:
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        target_asha = str((raw_pat or {}).get("assigned_asha_id") or "ASHA001")
        req_id = f"CONN-{len(self.store.asha_connections) + 1:04d}"
        entry = {
            "request_id": req_id,
            "patient_id": clean_pid,
            "target_asha_id": target_asha,
            "topic": topic.strip(),
            "urgency": urgency,
            "created_at_utc": datetime.now(timezone.utc).isoformat(),
            "status": "queued_for_asha",
        }
        self.store.asha_connections.append(entry)
        return entry

    def record_escalation_event(
        self,
        *,
        conversation_id: str,
        actor_role: str,
        actor_id: str,
        signs_count: int,
    ) -> None:
        self.store.escalations.append(
            {
                "timestamp_utc": datetime.now(timezone.utc).isoformat(),
                "conversation_id": conversation_id,
                "actor_role": actor_role,
                "actor_id": actor_id,
                "signs_count": signs_count,
            }
        )

    def sync_offline_records(
        self,
        *,
        actor: AccessActorContext,
        visits: Sequence[OfflineVisitSyncItem] = (),
        reminders: Sequence[OfflineReminderSyncItem] = (),
        patients: Sequence[OfflinePatientSyncItem] = (),
        supervisor_explicitly_authorized: bool = False,
    ) -> SyncBatchResult:
        outcomes: list[SyncItemOutcome] = []
        synced_count = 0
        conflict_count = 0
        failed_count = 0

        for pat_item in patients:
            clean_pid = pat_item.patient_id.strip().upper()
            clean_asha = pat_item.assigned_asha_id.strip().upper()
            try:
                if actor.role == "MOTHER":
                    raise DataAccessDeniedError(
                        "Mother accounts cannot sync cohort patient rosters."
                    )
                if actor.role in ("SUPERVISOR", "ADMIN") and not supervisor_explicitly_authorized:
                    raise DataAccessDeniedError(
                        "Supervisor roster sync requires explicit authorization."
                    )
                if actor.role == "ASHA_WORKER":
                    if clean_asha != actor.actor_id.strip().upper():
                        raise DataAccessDeniedError(
                            "ASHA workers may only sync patients assigned to their own ID."
                        )
                    self.authorize_patient_access(
                        actor=actor,
                        patient_id=clean_pid,
                        supervisor_explicitly_authorized=False,
                        record_assigned_asha_id=clean_asha,
                    )

                existing = self.store.patients.get(clean_pid)
                existing_ver = int(existing.get("version", 1)) if existing else 0
                if existing and pat_item.version < existing_ver:
                    conflict_count += 1
                    outcomes.append(
                        SyncItemOutcome(
                            client_record_id=clean_pid,
                            record_kind="patient",
                            sync_status="failed-sync",
                            outcome="conflict_rejected",
                            detail="Newer server patient profile exists; stale update skipped.",
                        )
                    )
                    continue

                self.store.patients[clean_pid] = {
                    **(existing or {}),
                    "full_name": pat_item.full_name.strip(),
                    "village": pat_item.village.strip(),
                    "gestational_week": pat_item.gestational_week,
                    "trimester": pat_item.trimester,
                    "edd": pat_item.edd,
                    "assigned_asha_id": clean_asha,
                    "status": pat_item.care_status,
                    "next_visit": pat_item.next_visit,
                    "record_status": pat_item.record_status,
                    "updated_at_utc": pat_item.client_updated_at_utc,
                    "version": max(existing_ver, pat_item.version),
                    "sync_status": "synced",
                    "is_synthetic_demo": bool(
                        existing.get("is_synthetic_demo", False) if existing else False
                    ),
                }
                synced_count += 1
                outcomes.append(
                    SyncItemOutcome(
                        client_record_id=clean_pid,
                        record_kind="patient",
                        sync_status="synced",
                        outcome="synced",
                        server_record_id=clean_pid,
                        detail="Patient roster entry synchronized.",
                    )
                )
            except (DataAccessDeniedError, ValueError) as exc:
                failed_count += 1
                outcomes.append(
                    SyncItemOutcome(
                        client_record_id=clean_pid,
                        record_kind="patient",
                        sync_status="failed-sync",
                        outcome="failed_sync",
                        detail=str(exc),
                    )
                )

        for item in visits:
            try:
                if item.idempotency_key and any(
                    v.get("idempotency_key") == item.idempotency_key for v in self.store.visits
                ):
                    matched = next(
                        v for v in self.store.visits if v.get("idempotency_key") == item.idempotency_key
                    )
                    outcomes.append(
                        SyncItemOutcome(
                            client_record_id=item.client_record_id,
                            record_kind="visit",
                            sync_status="synced",
                            outcome="idempotent_replay",
                            server_record_id=str(matched.get("visit_id")),
                            detail="Already synchronized earlier (idempotent retry).",
                        )
                    )
                    synced_count += 1
                    continue

                pat = self.store.patients.get(item.patient_id.strip().upper())
                server_ver = int(pat.get("version", 1)) if pat else 1
                server_ts = str(pat.get("updated_at_utc", "")) if pat else ""
                if (
                    item.expected_patient_version is not None
                    and item.expected_patient_version < server_ver
                ) or (server_ts and item.client_updated_at_utc < server_ts):
                    conflict_count += 1
                    outcomes.append(
                        SyncItemOutcome(
                            client_record_id=item.client_record_id,
                            record_kind="visit",
                            sync_status="failed-sync",
                            outcome="conflict_rejected",
                            detail="Newer server state exists; stale local write was not overwritten.",
                        )
                    )
                    continue

                saved = self.record_antenatal_visit(
                    actor=actor,
                    patient_id=item.patient_id,
                    visit_date=item.visit_date,
                    visit_type=item.visit_type,
                    systolic_bp=item.systolic_bp,
                    diastolic_bp=item.diastolic_bp,
                    weight_kg=item.weight_kg,
                    observations=item.observations,
                    idempotency_key=item.idempotency_key,
                    sync_status="synced",
                    supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                )
                synced_count += 1
                outcomes.append(
                    SyncItemOutcome(
                        client_record_id=item.client_record_id,
                        record_kind="visit",
                        sync_status="synced",
                        outcome="synced",
                        server_record_id=saved.visit_id,
                        detail="Visit synchronized to server store.",
                    )
                )
            except (DataAccessDeniedError, DuplicateSubmissionError, ValueError) as exc:
                failed_count += 1
                outcomes.append(
                    SyncItemOutcome(
                        client_record_id=item.client_record_id,
                        record_kind="visit",
                        sync_status="failed-sync",
                        outcome="failed_sync",
                        detail=str(exc),
                    )
                )

        for rem in reminders:
            try:
                if rem.idempotency_key and any(
                    r.get("idempotency_key") == rem.idempotency_key for r in self.store.reminders
                ):
                    matched_r = next(
                        r for r in self.store.reminders if r.get("idempotency_key") == rem.idempotency_key
                    )
                    outcomes.append(
                        SyncItemOutcome(
                            client_record_id=rem.client_record_id,
                            record_kind="reminder",
                            sync_status="synced",
                            outcome="idempotent_replay",
                            server_record_id=str(matched_r.get("reminder_id")),
                            detail="Reminder already synchronized earlier.",
                        )
                    )
                    synced_count += 1
                    continue

                saved_r = self.create_reminder(
                    actor=actor,
                    patient_id=rem.patient_id,
                    title=rem.title,
                    due_date=rem.due_date,
                    notes=rem.notes,
                    idempotency_key=rem.idempotency_key,
                    sync_status="synced",
                    supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                )
                synced_count += 1
                outcomes.append(
                    SyncItemOutcome(
                        client_record_id=rem.client_record_id,
                        record_kind="reminder",
                        sync_status="synced",
                        outcome="synced",
                        server_record_id=saved_r.reminder_id,
                        detail="Reminder synchronized to server store.",
                    )
                )
            except (DataAccessDeniedError, DuplicateSubmissionError, ValueError) as exc:
                failed_count += 1
                outcomes.append(
                    SyncItemOutcome(
                        client_record_id=rem.client_record_id,
                        record_kind="reminder",
                        sync_status="failed-sync",
                        outcome="failed_sync",
                        detail=str(exc),
                    )
                )

        return SyncBatchResult(
            synced_count=synced_count,
            conflict_count=conflict_count,
            failed_count=failed_count,
            outcomes=outcomes,
        )

    def check_appointment_availability(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        preferred_date: str | None = None,
        days_ahead: int = 7,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[AppointmentSlotDTO]:
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        booked = self.list_appointments(
            actor=actor,
            patient_id=clean_pid,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )
        village = str(raw_pat.get("village", "")) if raw_pat else ""
        location = f"{village} Sub-Centre".strip() if village else "Primary Health Centre (PHC)"
        return build_verified_clinic_slots(
            location=location,
            booked_appointments=booked,
            preferred_date=preferred_date,
            days_ahead=days_ahead,
        )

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
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        clean_time = appointment_time.strip()
        for existing in self.store.appointments:
            if idempotency_key and existing.get("idempotency_key") == idempotency_key:
                raise DuplicateSubmissionError("This appointment request was already scheduled.")
            if (
                str(existing.get("patient_id", "")).upper() == clean_pid
                and str(existing.get("date", "")) == date
                and str(existing.get("appointment_time") or "").strip().upper() == clean_time.upper()
                and existing.get("status") != "cancelled"
            ):
                raise DuplicateSubmissionError(
                    f"An appointment on {date} at {clean_time} is already scheduled."
                )

        village = str(raw_pat.get("village", "")) if raw_pat else ""
        resolved_loc = location.strip() or (
            f"{village} Sub-Centre".strip() if village else "Primary Health Centre (PHC)"
        )
        apt_code = f"APT-{len(self.store.appointments) + 1:04d}"
        now_iso = datetime.now(timezone.utc).isoformat()
        record = {
            "appointment_code": apt_code,
            "patient_id": clean_pid,
            "date": date,
            "appointment_time": clean_time,
            "appointment_type": appointment_type,
            "location": resolved_loc,
            "assigned_asha_id": str(raw_pat.get("assigned_asha_id", "")) if raw_pat else "",
            "status": "scheduled",
            "notes": notes.strip() or f"Booked via MOTHER assistant ({actor.role})",
            "updated_at_utc": now_iso,
            "sync_status": "local-only",
            "idempotency_key": idempotency_key,
        }
        self.store.appointments.append(record)
        if raw_pat is not None:
            raw_pat["next_visit"] = date
            raw_pat["updated_at_utc"] = now_iso
            raw_pat["version"] = int(raw_pat.get("version", 1)) + 1
        return AppointmentDTO(
            appointment_code=apt_code,
            patient_id=clean_pid,
            date=date,
            appointment_time=clean_time,
            appointment_type=appointment_type,
            location=resolved_loc,
            assigned_asha_id=record["assigned_asha_id"],
            status="scheduled",
            notes=record["notes"],
            updated_at_utc=now_iso,
            sync_status="local-only",
        )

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
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        target_code = appointment_code.strip().upper()
        matched = next(
            (
                a
                for a in self.store.appointments
                if str(a.get("appointment_code", "")).upper() == target_code
                and str(a.get("patient_id", "")).upper() == clean_pid
            ),
            None,
        )
        if matched is None:
            raise ValueError(f"Appointment '{target_code}' was not found for patient {clean_pid}.")
        if matched.get("status") == "cancelled":
            raise ValueError(f"Appointment '{target_code}' is already cancelled.")

        now_iso = datetime.now(timezone.utc).isoformat()
        matched["date"] = new_date
        if new_time is not None and new_time.strip():
            matched["appointment_time"] = new_time.strip()
        if location is not None and location.strip():
            matched["location"] = location.strip()
        matched["status"] = "scheduled"
        if reason.strip():
            matched["notes"] = f"Rescheduled: {reason.strip()}"
        matched["updated_at_utc"] = now_iso
        if raw_pat is not None:
            raw_pat["next_visit"] = new_date
            raw_pat["updated_at_utc"] = now_iso
            raw_pat["version"] = int(raw_pat.get("version", 1)) + 1

        return AppointmentDTO(
            appointment_code=str(matched.get("appointment_code")),
            patient_id=clean_pid,
            date=str(matched.get("date")),
            appointment_time=matched.get("appointment_time"),
            appointment_type=str(matched.get("appointment_type", "antenatal-checkup")),
            location=str(matched.get("location", "")),
            assigned_asha_id=str(matched.get("assigned_asha_id", "")),
            status=str(matched.get("status", "scheduled")),
            notes=matched.get("notes"),
            updated_at_utc=now_iso,
            sync_status=matched.get("sync_status", "local-only"),
        )

    def cancel_appointment(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        appointment_code: str,
        reason: str = "",
        supervisor_explicitly_authorized: bool = False,
    ) -> AppointmentDTO:
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        target_code = appointment_code.strip().upper()
        matched = next(
            (
                a
                for a in self.store.appointments
                if str(a.get("appointment_code", "")).upper() == target_code
                and str(a.get("patient_id", "")).upper() == clean_pid
            ),
            None,
        )
        if matched is None:
            raise ValueError(f"Appointment '{target_code}' was not found for patient {clean_pid}.")

        now_iso = datetime.now(timezone.utc).isoformat()
        matched["status"] = "cancelled"
        if reason.strip():
            matched["notes"] = f"Cancelled: {reason.strip()}"
        matched["updated_at_utc"] = now_iso

        remaining = [
            str(a.get("date", ""))
            for a in self.store.appointments
            if str(a.get("patient_id", "")).upper() == clean_pid
            and a.get("status") == "scheduled"
        ]
        if raw_pat is not None:
            raw_pat["next_visit"] = min(remaining) if remaining else "Pending"
            raw_pat["updated_at_utc"] = now_iso
            raw_pat["version"] = int(raw_pat.get("version", 1)) + 1

        return AppointmentDTO(
            appointment_code=str(matched.get("appointment_code")),
            patient_id=clean_pid,
            date=str(matched.get("date")),
            appointment_time=matched.get("appointment_time"),
            appointment_type=str(matched.get("appointment_type", "antenatal-checkup")),
            location=str(matched.get("location", "")),
            assigned_asha_id=str(matched.get("assigned_asha_id", "")),
            status="cancelled",
            notes=matched.get("notes"),
            updated_at_utc=now_iso,
            sync_status=matched.get("sync_status", "local-only"),
        )

    def generate_daily_task_summary(
        self,
        *,
        actor: AccessActorContext,
        include_routine: bool = False,
        supervisor_explicitly_authorized: bool = False,
    ) -> dict[str, Any]:
        if actor.role == "MOTHER":
            raise DataAccessDeniedError(
                "Mother accounts cannot generate ASHA worker cohort task summaries."
            )
        cohort = self.search_assigned_mothers(
            actor=actor,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )
        appts_by_pid: dict[str, list[AppointmentDTO]] = {}
        rems_by_pid: dict[str, list[ReminderDTO]] = {}
        for pat in cohort:
            appts_by_pid[pat.patient_id] = self.list_appointments(
                actor=actor,
                patient_id=pat.patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            )
            rems_by_pid[pat.patient_id] = self.list_reminders(
                actor=actor,
                patient_id=pat.patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            )
        return assemble_daily_task_summary(
            patients=cohort,
            appointments_by_pid=appts_by_pid,
            reminders_by_pid=rems_by_pid,
            include_routine=include_routine,
        )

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
        if actor.role == "MOTHER":
            raise DataAccessDeniedError(
                "Mother accounts cannot modify ASHA clinical coordination fields directly."
            )
        raw_pat = self.store.patients.get(patient_id.strip().upper())
        clean_pid = self.authorize_patient_access(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
            record_assigned_asha_id=raw_pat.get("assigned_asha_id") if raw_pat else None,
        )
        if raw_pat is None:
            raise ValueError(f"Patient {clean_pid} was not found.")
        cur_ver = int(raw_pat.get("version", 1))
        if expected_version is not None and expected_version != cur_ver:
            raise DataConflictError(
                f"Patient {clean_pid} record was updated concurrently; please refresh before saving."
            )
        if next_visit is not None and next_visit.strip():
            raw_pat["next_visit"] = next_visit.strip()
        if care_status is not None and care_status.strip():
            raw_pat["status"] = care_status.strip()
        if coordination_note.strip():
            raw_pat["coordination_note"] = coordination_note.strip()
        raw_pat["updated_at_utc"] = datetime.now(timezone.utc).isoformat()
        raw_pat["version"] = cur_ver + 1
        return self._to_patient_dto(clean_pid, raw_pat)
