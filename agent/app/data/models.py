"""Typed application data DTOs, sync statuses, and domain errors (Stage 2.3)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

SyncStatus = Literal["local-only", "synced", "pending-sync", "failed-sync"]


class DataAccessDeniedError(PermissionError):
    """Raised when an actor attempts unauthorized read/write at the data boundary."""


class DuplicateSubmissionError(ValueError):
    """Raised when a duplicate reminder or antenatal visit submission is prevented."""


class DataConflictError(RuntimeError):
    """Raised when stale local changes attempt to overwrite newer server records."""


class PatientRecordDTO(BaseModel):
    """Sanitized patient overview aligning with MotherDbRecord without raw PII leakage."""

    model_config = ConfigDict(extra="forbid")

    patient_id: str
    full_name: str
    village: str = ""
    gestational_week: int | None = None
    trimester: str | None = None
    edd: str | None = None
    assigned_asha_id: str = ""
    care_status: str = "routine"
    next_visit: str = "Pending"
    record_status: Literal["active", "archived"] = "active"
    updated_at_utc: str = ""
    version: int = 1
    sync_status: SyncStatus = "local-only"
    is_synthetic_demo: bool = False
    age_years: int | None = None
    parity: int | None = None
    gravida: int | None = None
    anc_visits_count: int | None = None
    systolic_bp: int | None = None
    diastolic_bp: int | None = None
    blood_sugar_mmol: float | None = None
    body_temp_f: float | None = None
    heart_rate_bpm: int | None = None
    haemoglobin_g_dl: float | None = None
    last_measured_at_utc: str | None = None
    warning_indicators: list[str] = Field(default_factory=list)
    measurements_are_synthetic: bool = False


class AntenatalVisitDTO(BaseModel):
    """Typed antenatal visit record mirroring AntenatalVisitDbRecord."""

    model_config = ConfigDict(extra="forbid")

    visit_id: str
    patient_id: str
    visit_date: str
    visit_type: str
    visit_location: str = ""
    recorded_by: str = ""
    systolic_bp: int | None = None
    diastolic_bp: int | None = None
    weight_kg: float | None = None
    haemoglobin_g_dl: float | None = None
    observations: str = ""
    created_at_utc: str = ""
    updated_at_utc: str = ""
    version: int = 1
    sync_status: SyncStatus = "local-only"
    idempotency_key: str | None = None


class AppointmentDTO(BaseModel):
    """Typed antenatal appointment record mirroring AppointmentDbRecord."""

    model_config = ConfigDict(extra="forbid")

    appointment_code: str
    patient_id: str
    date: str
    appointment_time: str | None = None
    appointment_type: str = "antenatal-checkup"
    location: str = ""
    assigned_asha_id: str = ""
    status: str = "scheduled"
    notes: str | None = None
    updated_at_utc: str = ""
    sync_status: SyncStatus = "local-only"


class AppointmentSlotDTO(BaseModel):
    """Clinic appointment availability slot derived from verified schedule data."""

    model_config = ConfigDict(extra="forbid")

    slot_id: str
    date: str
    appointment_time: str
    location: str
    appointment_type: str = "antenatal-checkup"
    available: bool = True


class ReminderDTO(BaseModel):
    """Typed reminder record aligning with local NotificationDbRecord reminder entries."""

    model_config = ConfigDict(extra="forbid")

    reminder_id: str
    patient_id: str
    title: str
    due_date: str
    notes: str = ""
    created_by: str = ""
    created_at_utc: str = ""
    updated_at_utc: str = ""
    status: str = "scheduled"
    sync_status: SyncStatus = "local-only"
    idempotency_key: str | None = None


class ReferralDraftDTO(BaseModel):
    """Protocol-grounded non-diagnostic referral draft prepared by ASHA after confirmation."""

    model_config = ConfigDict(extra="forbid")

    referral_id: str
    patient_id: str
    prepared_by: str
    protocol_trigger: str
    urgency: str = "priority"
    summary_notes: str = ""
    destination_facility: str = "Nearest Primary Health Centre (PHC)"
    status: str = "pending_clinician_review"
    created_at_utc: str = ""
    sync_status: SyncStatus = "local-only"
    idempotency_key: str | None = None


class OfflineVisitSyncItem(BaseModel):
    """Offline antenatal visit payload submitted by an authenticated client for sync."""

    model_config = ConfigDict(extra="forbid")

    client_record_id: str = Field(..., min_length=1, max_length=64)
    patient_id: str = Field(..., min_length=2, max_length=32)
    visit_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    visit_type: str = Field(
        ...,
        pattern=r"^(home-visit|health-centre-visit|hospital-visit|other)$",
    )
    systolic_bp: int | None = Field(default=None, ge=50, le=260)
    diastolic_bp: int | None = Field(default=None, ge=30, le=160)
    weight_kg: float | None = Field(default=None, ge=25.0, le=200.0)
    observations: str = Field(default="", max_length=500)
    client_updated_at_utc: str = Field(..., min_length=10, max_length=64)
    expected_patient_version: int | None = Field(default=None, ge=1)
    idempotency_key: str | None = Field(default=None, max_length=80)


class OfflineReminderSyncItem(BaseModel):
    """Offline reminder payload submitted by an authenticated client for sync."""

    model_config = ConfigDict(extra="forbid")

    client_record_id: str = Field(..., min_length=1, max_length=64)
    patient_id: str = Field(..., min_length=2, max_length=32)
    title: str = Field(..., min_length=2, max_length=120)
    due_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    notes: str = Field(default="", max_length=250)
    client_updated_at_utc: str = Field(..., min_length=10, max_length=64)
    idempotency_key: str | None = Field(default=None, max_length=80)


class OfflinePatientSyncItem(BaseModel):
    """PII-minimized patient roster sync item (never accepts mobile phone, Aadhaar, email, or address)."""

    model_config = ConfigDict(extra="forbid")

    patient_id: str = Field(..., min_length=2, max_length=32)
    full_name: str = Field(..., min_length=1, max_length=120)
    village: str = Field(default="", max_length=120)
    gestational_week: int | None = Field(default=None, ge=1, le=45)
    trimester: str | None = Field(default=None, max_length=32)
    edd: str | None = Field(default=None, max_length=32)
    assigned_asha_id: str = Field(..., min_length=2, max_length=32)
    care_status: str = Field(default="routine", max_length=32)
    next_visit: str = Field(default="Pending", max_length=64)
    record_status: Literal["active", "archived"] = "active"
    client_updated_at_utc: str = Field(..., min_length=10, max_length=64)
    version: int = Field(default=1, ge=1)


class SyncItemOutcome(BaseModel):
    """Explicit outcome per offline record synced against server state."""

    model_config = ConfigDict(extra="forbid")

    client_record_id: str
    record_kind: Literal["visit", "reminder", "patient"]
    sync_status: SyncStatus
    outcome: Literal["synced", "idempotent_replay", "conflict_rejected", "failed_sync"]
    server_record_id: str | None = None
    detail: str


class SyncBatchResult(BaseModel):
    """Summary returned by server sync boundary without silent data loss."""

    model_config = ConfigDict(extra="forbid")

    synced_count: int
    conflict_count: int
    failed_count: int
    outcomes: list[SyncItemOutcome] = Field(default_factory=list)
    limitation_note: str = (
        "Direct live connection to browser IndexedDB from Python is unsupported across runtimes; "
        "clients synchronize explicitly via authenticated API envelopes."
    )
    extra_metadata: dict[str, Any] = Field(default_factory=dict)
