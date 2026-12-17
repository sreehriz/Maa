"""Persistent SQLite ApplicationDataAdapter for MOTHER server-side agent data."""

from __future__ import annotations

import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Sequence

from agent.app.data.base_adapter import ApplicationDataAdapter
from agent.app.data.models import (
    AntenatalVisitDTO,
    AppointmentDTO,
    DataAccessDeniedError,
    DuplicateSubmissionError,
    OfflineReminderSyncItem,
    OfflineVisitSyncItem,
    PatientRecordDTO,
    ReferralDraftDTO,
    ReminderDTO,
    SyncBatchResult,
    SyncItemOutcome,
    SyncStatus,
)
from ml.integration.schemas.common_types import AccessActorContext


class SqliteApplicationDataAdapter(ApplicationDataAdapter):
    """Disk-persisted SQLite implementation enforcing RBAC, uniqueness, and conflict safety."""

    adapter_kind = "sqlite"

    def __init__(self, db_path: str | Path) -> None:
        self._db_path = str(db_path)
        if self._db_path != ":memory:":
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self._db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def close(self) -> None:
        """Close SQLite handle cleanly."""
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock, self._conn:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS patients (
                    patient_id TEXT PRIMARY KEY,
                    full_name TEXT NOT NULL,
                    village TEXT NOT NULL DEFAULT '',
                    gestational_week INTEGER,
                    trimester TEXT,
                    edd TEXT,
                    assigned_asha_id TEXT NOT NULL DEFAULT '',
                    care_status TEXT NOT NULL DEFAULT 'routine',
                    next_visit TEXT NOT NULL DEFAULT 'Pending',
                    record_status TEXT NOT NULL DEFAULT 'active',
                    updated_at_utc TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1,
                    sync_status TEXT NOT NULL DEFAULT 'synced',
                    is_synthetic_demo INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS appointments (
                    appointment_code TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL,
                    appointment_date TEXT NOT NULL,
                    appointment_time TEXT,
                    appointment_type TEXT NOT NULL DEFAULT 'antenatal-checkup',
                    location TEXT NOT NULL DEFAULT '',
                    assigned_asha_id TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'scheduled',
                    notes TEXT,
                    updated_at_utc TEXT NOT NULL,
                    sync_status TEXT NOT NULL DEFAULT 'synced'
                );

                CREATE TABLE IF NOT EXISTS antenatal_visits (
                    visit_id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL,
                    visit_date TEXT NOT NULL,
                    visit_type TEXT NOT NULL,
                    visit_location TEXT NOT NULL DEFAULT '',
                    recorded_by TEXT NOT NULL,
                    systolic_bp INTEGER,
                    diastolic_bp INTEGER,
                    weight_kg REAL,
                    haemoglobin_g_dl REAL,
                    observations TEXT NOT NULL DEFAULT '',
                    created_at_utc TEXT NOT NULL,
                    updated_at_utc TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1,
                    sync_status TEXT NOT NULL DEFAULT 'local-only',
                    idempotency_key TEXT UNIQUE
                );

                CREATE TABLE IF NOT EXISTS reminders (
                    reminder_id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    title_norm TEXT NOT NULL,
                    due_date TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    created_by TEXT NOT NULL,
                    created_at_utc TEXT NOT NULL,
                    updated_at_utc TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'scheduled',
                    sync_status TEXT NOT NULL DEFAULT 'local-only',
                    idempotency_key TEXT UNIQUE,
                    UNIQUE(patient_id, title_norm, due_date)
                );

                CREATE TABLE IF NOT EXISTS asha_connections (
                    request_id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL,
                    target_asha_id TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    urgency TEXT NOT NULL,
                    created_at_utc TEXT NOT NULL,
                    status TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS escalations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp_utc TEXT NOT NULL,
                    conversation_id TEXT NOT NULL,
                    actor_role TEXT NOT NULL,
                    actor_id TEXT NOT NULL,
                    signs_count INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS referrals (
                    referral_id TEXT PRIMARY KEY,
                    patient_id TEXT NOT NULL,
                    prepared_by TEXT NOT NULL,
                    protocol_trigger TEXT NOT NULL,
                    trigger_norm TEXT NOT NULL,
                    urgency TEXT NOT NULL,
                    summary_notes TEXT NOT NULL DEFAULT '',
                    destination_facility TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending_clinician_review',
                    created_at_utc TEXT NOT NULL,
                    sync_status TEXT NOT NULL DEFAULT 'local-only',
                    idempotency_key TEXT UNIQUE
                );
                """
            )

    @staticmethod
    def _row_to_patient(row: sqlite3.Row) -> PatientRecordDTO:
        return PatientRecordDTO(
            patient_id=str(row["patient_id"]),
            full_name=str(row["full_name"]),
            village=str(row["village"]),
            gestational_week=row["gestational_week"],
            trimester=row["trimester"],
            edd=row["edd"],
            assigned_asha_id=str(row["assigned_asha_id"]),
            care_status=str(row["care_status"]),
            next_visit=str(row["next_visit"]),
            record_status="archived" if row["record_status"] == "archived" else "active",
            updated_at_utc=str(row["updated_at_utc"]),
            version=int(row["version"]),
            sync_status=row["sync_status"],
            is_synthetic_demo=bool(row["is_synthetic_demo"]),
        )

    @staticmethod
    def _row_to_visit(row: sqlite3.Row) -> AntenatalVisitDTO:
        return AntenatalVisitDTO(
            visit_id=str(row["visit_id"]),
            patient_id=str(row["patient_id"]),
            visit_date=str(row["visit_date"]),
            visit_type=str(row["visit_type"]),
            visit_location=str(row["visit_location"]),
            recorded_by=str(row["recorded_by"]),
            systolic_bp=row["systolic_bp"],
            diastolic_bp=row["diastolic_bp"],
            weight_kg=row["weight_kg"],
            haemoglobin_g_dl=row["haemoglobin_g_dl"],
            observations=str(row["observations"]),
            created_at_utc=str(row["created_at_utc"]),
            updated_at_utc=str(row["updated_at_utc"]),
            version=int(row["version"]),
            sync_status=row["sync_status"],
            idempotency_key=row["idempotency_key"],
        )

    @staticmethod
    def _row_to_appointment(row: sqlite3.Row) -> AppointmentDTO:
        return AppointmentDTO(
            appointment_code=str(row["appointment_code"]),
            patient_id=str(row["patient_id"]),
            date=str(row["appointment_date"]),
            appointment_time=row["appointment_time"],
            appointment_type=str(row["appointment_type"]),
            location=str(row["location"]),
            assigned_asha_id=str(row["assigned_asha_id"]),
            status=str(row["status"]),
            notes=row["notes"],
            updated_at_utc=str(row["updated_at_utc"]),
            sync_status=row["sync_status"],
        )

    @staticmethod
    def _row_to_reminder(row: sqlite3.Row) -> ReminderDTO:
        return ReminderDTO(
            reminder_id=str(row["reminder_id"]),
            patient_id=str(row["patient_id"]),
            title=str(row["title"]),
            due_date=str(row["due_date"]),
            notes=str(row["notes"]),
            created_by=str(row["created_by"]),
            created_at_utc=str(row["created_at_utc"]),
            updated_at_utc=str(row["updated_at_utc"]),
            status=str(row["status"]),
            sync_status=row["sync_status"],
            idempotency_key=row["idempotency_key"],
        )

    def upsert_patient(self, patient: PatientRecordDTO) -> None:
        """Persist or update a typed patient record cleanly (trusted host setup/sync only)."""
        now_iso = patient.updated_at_utc or datetime.now(timezone.utc).isoformat()
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO patients (
                    patient_id, full_name, village, gestational_week, trimester, edd,
                    assigned_asha_id, care_status, next_visit, record_status,
                    updated_at_utc, version, sync_status, is_synthetic_demo
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(patient_id) DO UPDATE SET
                    full_name=excluded.full_name,
                    village=excluded.village,
                    gestational_week=excluded.gestational_week,
                    trimester=excluded.trimester,
                    edd=excluded.edd,
                    assigned_asha_id=excluded.assigned_asha_id,
                    care_status=excluded.care_status,
                    next_visit=excluded.next_visit,
                    record_status=excluded.record_status,
                    updated_at_utc=excluded.updated_at_utc,
                    version=excluded.version,
                    sync_status=excluded.sync_status,
                    is_synthetic_demo=excluded.is_synthetic_demo
                """,
                (
                    patient.patient_id.strip().upper(),
                    patient.full_name.strip(),
                    patient.village.strip(),
                    patient.gestational_week,
                    patient.trimester,
                    patient.edd,
                    patient.assigned_asha_id.strip().upper(),
                    patient.care_status,
                    patient.next_visit,
                    patient.record_status,
                    now_iso,
                    patient.version,
                    patient.sync_status,
                    1 if patient.is_synthetic_demo else 0,
                ),
            )

    def upsert_appointment(self, apt: AppointmentDTO) -> None:
        """Persist or update an appointment record cleanly (trusted host setup/sync only)."""
        now_iso = apt.updated_at_utc or datetime.now(timezone.utc).isoformat()
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO appointments (
                    appointment_code, patient_id, appointment_date, appointment_time,
                    appointment_type, location, assigned_asha_id, status, notes,
                    updated_at_utc, sync_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(appointment_code) DO UPDATE SET
                    appointment_date=excluded.appointment_date,
                    appointment_time=excluded.appointment_time,
                    appointment_type=excluded.appointment_type,
                    location=excluded.location,
                    assigned_asha_id=excluded.assigned_asha_id,
                    status=excluded.status,
                    notes=excluded.notes,
                    updated_at_utc=excluded.updated_at_utc,
                    sync_status=excluded.sync_status
                """,
                (
                    apt.appointment_code.strip().upper(),
                    apt.patient_id.strip().upper(),
                    apt.date,
                    apt.appointment_time,
                    apt.appointment_type,
                    apt.location,
                    apt.assigned_asha_id.strip().upper(),
                    apt.status,
                    apt.notes,
                    now_iso,
                    apt.sync_status,
                ),
            )

    def _fetch_patient_row(self, clean_pid: str) -> sqlite3.Row | None:
        return self._conn.execute(
            "SELECT * FROM patients WHERE patient_id = ?",
            (clean_pid,),
        ).fetchone()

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
        with self._lock:
            row = self._fetch_patient_row(clean_pid)
            if row is None:
                return None, []
            self.authorize_patient_access(
                actor=actor,
                patient_id=clean_pid,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]),
            )
            dto = self._row_to_patient(row)
            visit_rows = self._conn.execute(
                "SELECT * FROM antenatal_visits WHERE patient_id = ? ORDER BY visit_date DESC",
                (clean_pid,),
            ).fetchall()
            visits = [self._row_to_visit(r) for r in visit_rows]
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

        with self._lock:
            if actor.role == "ASHA_WORKER":
                rows = self._conn.execute(
                    "SELECT * FROM patients WHERE assigned_asha_id = ? AND record_status = 'active'",
                    (actor.actor_id.strip().upper(),),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM patients WHERE record_status = 'active'"
                ).fetchall()

        q = query.strip().lower()
        results: list[PatientRecordDTO] = []
        for row in rows:
            dto = self._row_to_patient(row)
            if actor.role == "ASHA_WORKER" and dto.patient_id not in actor.assigned_patient_ids:
                continue
            if status_filter and dto.care_status != status_filter:
                continue
            if (
                q
                and q not in dto.patient_id.lower()
                and q not in dto.full_name.lower()
                and q not in dto.village.lower()
            ):
                continue
            results.append(dto)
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
        return [
            p
            for p in cohort
            if p.care_status in ("flagged", "follow-up") or include_routine
        ][:25]

    def list_appointments(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[AppointmentDTO]:
        with self._lock:
            row = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]) if row else None,
            )
            if status_filter:
                apt_rows = self._conn.execute(
                    "SELECT * FROM appointments WHERE patient_id = ? AND status = ? ORDER BY appointment_date ASC LIMIT 20",
                    (clean_pid, status_filter),
                ).fetchall()
            else:
                apt_rows = self._conn.execute(
                    "SELECT * FROM appointments WHERE patient_id = ? ORDER BY appointment_date ASC LIMIT 20",
                    (clean_pid,),
                ).fetchall()
            return [self._row_to_appointment(r) for r in apt_rows]

    def list_antenatal_visits(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        limit: int = 5,
        supervisor_explicitly_authorized: bool = False,
    ) -> tuple[int, list[AntenatalVisitDTO]]:
        with self._lock:
            row = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]) if row else None,
            )
            total_row = self._conn.execute(
                "SELECT COUNT(*) AS cnt FROM antenatal_visits WHERE patient_id = ?",
                (clean_pid,),
            ).fetchone()
            total = int(total_row["cnt"]) if total_row else 0
            visit_rows = self._conn.execute(
                "SELECT * FROM antenatal_visits WHERE patient_id = ? ORDER BY visit_date DESC, created_at_utc DESC LIMIT ?",
                (clean_pid, limit),
            ).fetchall()
            return total, [self._row_to_visit(r) for r in visit_rows]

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
        with self._lock:
            row = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]) if row else None,
            )
            clean_title = title.strip()
            norm_title = clean_title.lower()
            now_iso = datetime.now(timezone.utc).isoformat()
            rem_id = f"REM-{uuid.uuid4().hex[:8].upper()}"
            try:
                with self._conn:
                    self._conn.execute(
                        """
                        INSERT INTO reminders (
                            reminder_id, patient_id, title, title_norm, due_date, notes,
                            created_by, created_at_utc, updated_at_utc, status,
                            sync_status, idempotency_key
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)
                        """,
                        (
                            rem_id,
                            clean_pid,
                            clean_title,
                            norm_title,
                            due_date,
                            notes.strip(),
                            actor.actor_id,
                            now_iso,
                            now_iso,
                            sync_status,
                            idempotency_key,
                        ),
                    )
            except sqlite3.IntegrityError as exc:
                raise DuplicateSubmissionError(
                    f"Duplicate reminder prevented: '{clean_title}' for {due_date} is already saved."
                ) from exc
            created = self._conn.execute(
                "SELECT * FROM reminders WHERE reminder_id = ?",
                (rem_id,),
            ).fetchone()
            assert created is not None
            return self._row_to_reminder(created)

    def list_reminders(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        status_filter: str | None = None,
        supervisor_explicitly_authorized: bool = False,
    ) -> list[ReminderDTO]:
        with self._lock:
            row = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]) if row else None,
            )
            if status_filter:
                rows = self._conn.execute(
                    "SELECT * FROM reminders WHERE patient_id = ? AND status = ? ORDER BY due_date ASC LIMIT 25",
                    (clean_pid, status_filter.strip().lower()),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM reminders WHERE patient_id = ? ORDER BY due_date ASC LIMIT 25",
                    (clean_pid,),
                ).fetchall()
            return [self._row_to_reminder(r) for r in rows]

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
        with self._lock:
            pat = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(pat["assigned_asha_id"]) if pat else None,
            )
            target_id = reminder_id.strip().upper()
            existing = self._conn.execute(
                "SELECT * FROM reminders WHERE reminder_id = ? AND patient_id = ?",
                (target_id, clean_pid),
            ).fetchone()
            if existing is None:
                raise ValueError(f"Reminder '{target_id}' was not found for this permitted account.")

            new_status = status.strip().lower() if status else str(existing["status"])
            new_due = due_date.strip() if due_date else str(existing["due_date"])
            new_title = title.strip() if (title and title.strip()) else str(existing["title"])
            now_iso = datetime.now(timezone.utc).isoformat()
            try:
                with self._conn:
                    self._conn.execute(
                        """
                        UPDATE reminders
                        SET status = ?, due_date = ?, title = ?, title_norm = ?, updated_at_utc = ?
                        WHERE reminder_id = ? AND patient_id = ?
                        """,
                        (
                            new_status,
                            new_due,
                            new_title,
                            new_title.lower(),
                            now_iso,
                            target_id,
                            clean_pid,
                        ),
                    )
            except sqlite3.IntegrityError as exc:
                raise DuplicateSubmissionError(
                    f"Another reminder titled '{new_title}' for {new_due} already exists."
                ) from exc
            updated = self._conn.execute(
                "SELECT * FROM reminders WHERE reminder_id = ?",
                (target_id,),
            ).fetchone()
            assert updated is not None
            return self._row_to_reminder(updated)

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
        with self._lock:
            row = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]) if row else None,
            )
            clean_trigger = protocol_trigger.strip()
            dup = self._conn.execute(
                """
                SELECT referral_id FROM referrals
                WHERE patient_id = ? AND trigger_norm = ? AND status = 'pending_clinician_review'
                """,
                (clean_pid, clean_trigger.lower()),
            ).fetchone()
            if dup is not None:
                raise DuplicateSubmissionError(
                    f"An open referral draft for {clean_pid} with trigger '{clean_trigger}' already exists."
                )
            ref_id = f"REF-{uuid.uuid4().hex[:8].upper()}"
            now_iso = datetime.now(timezone.utc).isoformat()
            dest = destination_facility.strip() or "Nearest Primary Health Centre (PHC)"
            try:
                with self._conn:
                    self._conn.execute(
                        """
                        INSERT INTO referrals (
                            referral_id, patient_id, prepared_by, protocol_trigger, trigger_norm,
                            urgency, summary_notes, destination_facility, status,
                            created_at_utc, sync_status, idempotency_key
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending_clinician_review', ?, ?, ?)
                        """,
                        (
                            ref_id,
                            clean_pid,
                            actor.actor_id,
                            clean_trigger,
                            clean_trigger.lower(),
                            urgency,
                            summary_notes.strip(),
                            dest,
                            now_iso,
                            sync_status,
                            idempotency_key,
                        ),
                    )
            except sqlite3.IntegrityError as exc:
                raise DuplicateSubmissionError(
                    "Duplicate referral draft prevented (idempotency match)."
                ) from exc
            saved = self._conn.execute(
                "SELECT * FROM referrals WHERE referral_id = ?",
                (ref_id,),
            ).fetchone()
            assert saved is not None
            return ReferralDraftDTO(
                referral_id=str(saved["referral_id"]),
                patient_id=str(saved["patient_id"]),
                prepared_by=str(saved["prepared_by"]),
                protocol_trigger=str(saved["protocol_trigger"]),
                urgency=str(saved["urgency"]),
                summary_notes=str(saved["summary_notes"]),
                destination_facility=str(saved["destination_facility"]),
                status=str(saved["status"]),
                created_at_utc=str(saved["created_at_utc"]),
                sync_status=saved["sync_status"],
                idempotency_key=saved["idempotency_key"],
            )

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
        if systolic_bp is not None and diastolic_bp is not None and diastolic_bp >= systolic_bp:
            raise ValueError("Invalid BP: diastolic_bp must be lower than systolic_bp.")

        with self._lock:
            row = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]) if row else None,
            )

            dup = self._conn.execute(
                """
                SELECT visit_id FROM antenatal_visits
                WHERE patient_id = ? AND visit_date = ? AND visit_type = ?
                  AND systolic_bp IS ? AND diastolic_bp IS ? AND weight_kg IS ?
                """,
                (clean_pid, visit_date, visit_type, systolic_bp, diastolic_bp, weight_kg),
            ).fetchone()
            if dup is not None:
                raise DuplicateSubmissionError(
                    f"Duplicate ANC submission prevented for {clean_pid} on {visit_date}."
                )

            visit_id = f"VIS-{uuid.uuid4().hex[:8].upper()}"
            now_iso = datetime.now(timezone.utc).isoformat()
            try:
                with self._conn:
                    self._conn.execute(
                        """
                        INSERT INTO antenatal_visits (
                            visit_id, patient_id, visit_date, visit_type, visit_location,
                            recorded_by, systolic_bp, diastolic_bp, weight_kg,
                            observations, created_at_utc, updated_at_utc, version,
                            sync_status, idempotency_key
                        ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                        """,
                        (
                            visit_id,
                            clean_pid,
                            visit_date,
                            visit_type,
                            actor.actor_id,
                            systolic_bp,
                            diastolic_bp,
                            weight_kg,
                            observations.strip(),
                            now_iso,
                            now_iso,
                            sync_status,
                            idempotency_key,
                        ),
                    )
            except sqlite3.IntegrityError as exc:
                raise DuplicateSubmissionError(
                    "Duplicate antenatal visit submission prevented (idempotency conflict)."
                ) from exc

            saved = self._conn.execute(
                "SELECT * FROM antenatal_visits WHERE visit_id = ?",
                (visit_id,),
            ).fetchone()
            assert saved is not None
            return self._row_to_visit(saved)

    def queue_asha_connection(
        self,
        *,
        actor: AccessActorContext,
        patient_id: str,
        topic: str,
        urgency: str = "routine",
        supervisor_explicitly_authorized: bool = False,
    ) -> dict[str, Any]:
        with self._lock:
            row = self._fetch_patient_row(patient_id.strip().upper())
            clean_pid = self.authorize_patient_access(
                actor=actor,
                patient_id=patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                record_assigned_asha_id=str(row["assigned_asha_id"]) if row else None,
            )
            target_asha = str(row["assigned_asha_id"]) if row and row["assigned_asha_id"] else "ASHA001"
            req_id = f"CONN-{uuid.uuid4().hex[:8].upper()}"
            now_iso = datetime.now(timezone.utc).isoformat()
            with self._conn:
                self._conn.execute(
                    """
                    INSERT INTO asha_connections (
                        request_id, patient_id, target_asha_id, topic, urgency, created_at_utc, status
                    ) VALUES (?, ?, ?, ?, ?, ?, 'queued_for_asha')
                    """,
                    (req_id, clean_pid, target_asha, topic.strip(), urgency, now_iso),
                )
            return {
                "request_id": req_id,
                "patient_id": clean_pid,
                "target_asha_id": target_asha,
                "status": "queued_for_asha",
            }

    def record_escalation_event(
        self,
        *,
        conversation_id: str,
        actor_role: str,
        actor_id: str,
        signs_count: int,
    ) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO escalations (
                    timestamp_utc, conversation_id, actor_role, actor_id, signs_count
                ) VALUES (?, ?, ?, ?, ?)
                """,
                (now_iso, conversation_id, actor_role, actor_id, signs_count),
            )

    def sync_offline_records(
        self,
        *,
        actor: AccessActorContext,
        visits: Sequence[OfflineVisitSyncItem] = (),
        reminders: Sequence[OfflineReminderSyncItem] = (),
        supervisor_explicitly_authorized: bool = False,
    ) -> SyncBatchResult:
        outcomes: list[SyncItemOutcome] = []
        synced_count = 0
        conflict_count = 0
        failed_count = 0

        for item in visits:
            try:
                if actor.role == "MOTHER":
                    raise DataAccessDeniedError(
                        "Mother accounts cannot sync clinical antenatal visit records."
                    )
                with self._lock:
                    pat_row = self._fetch_patient_row(item.patient_id.strip().upper())
                clean_pid = self.authorize_patient_access(
                    actor=actor,
                    patient_id=item.patient_id,
                    supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                    record_assigned_asha_id=str(pat_row["assigned_asha_id"]) if pat_row else None,
                )
                if item.idempotency_key:
                    with self._lock:
                        existing = self._conn.execute(
                            "SELECT visit_id FROM antenatal_visits WHERE idempotency_key = ? AND patient_id = ?",
                            (item.idempotency_key, clean_pid),
                        ).fetchone()
                    if existing is not None:
                        synced_count += 1
                        outcomes.append(
                            SyncItemOutcome(
                                client_record_id=item.client_record_id,
                                record_kind="visit",
                                sync_status="synced",
                                outcome="idempotent_replay",
                                server_record_id=str(existing["visit_id"]),
                                detail="Already synchronized earlier (idempotent retry).",
                            )
                        )
                        continue

                if pat_row is not None:
                    server_ver = int(pat_row["version"])
                    server_ts = str(pat_row["updated_at_utc"])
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
                                detail="Newer server state exists; stale local write rejected to avoid data loss.",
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
                        detail="Visit persisted to SQLite store.",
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
                with self._lock:
                    pat_row_r = self._fetch_patient_row(rem.patient_id.strip().upper())
                clean_pid_r = self.authorize_patient_access(
                    actor=actor,
                    patient_id=rem.patient_id,
                    supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                    record_assigned_asha_id=str(pat_row_r["assigned_asha_id"]) if pat_row_r else None,
                )
                if rem.idempotency_key:
                    with self._lock:
                        existing_r = self._conn.execute(
                            "SELECT reminder_id FROM reminders WHERE idempotency_key = ? AND patient_id = ?",
                            (rem.idempotency_key, clean_pid_r),
                        ).fetchone()
                    if existing_r is not None:
                        synced_count += 1
                        outcomes.append(
                            SyncItemOutcome(
                                client_record_id=rem.client_record_id,
                                record_kind="reminder",
                                sync_status="synced",
                                outcome="idempotent_replay",
                                server_record_id=str(existing_r["reminder_id"]),
                                detail="Reminder already synchronized earlier.",
                            )
                        )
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
                        detail="Reminder persisted to SQLite store.",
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
