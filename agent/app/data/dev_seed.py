"""Development-only synthetic clinic store seeder for local UAT & dev server.

All records here are 100% fictional synthetic placeholders matching
`PatientAssignmentRegistry` allocations across `ASHA001`–`ASHA061` and
`P001`–`P609` from `maternal_dataset.csv`. Never used in production mode.
"""

from __future__ import annotations

import csv
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING

from agent.app.tools.base_tool import Stage1ApplicationDataStore
from ml.api.config import DEFAULT_ASHA_WORKER_COUNT, MATERNAL_DATASET_PATH

if TYPE_CHECKING:
    from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter

_SYNTHETIC_FIRST_NAMES = (
    "Asha",
    "Bhavani",
    "Chitra",
    "Deepika",
    "Ganga",
    "Hema",
    "Indira",
    "Janaki",
    "Kaveri",
    "Lalitha",
    "Malathi",
    "Nandini",
    "Padma",
    "Rekha",
    "Savitha",
    "Usha",
    "Vasudha",
    "Yamuna",
)
_SYNTHETIC_SURNAMES = (
    "Devi",
    "Gowda",
    "Kumari",
    "Naik",
    "Patel",
    "Rao",
    "Reddy",
    "Sharma",
    "Shetty",
    "Verma",
)
_SYNTHETIC_VILLAGES = (
    "Rampur Central",
    "Rampur North",
    "Rampur South",
    "Nandpur Hamlet",
    "Kishanpura",
    "Devanahalli Ward 2",
)


def _derive_trimester(week: int) -> str:
    if week <= 12:
        return "First Trimester"
    if week <= 27:
        return "Second Trimester"
    return "Third Trimester"


def _populate_dataset_cohort(
    store: Stage1ApplicationDataStore,
    dataset_path: Path = MATERNAL_DATASET_PATH,
    worker_count: int = DEFAULT_ASHA_WORKER_COUNT,
) -> None:
    """Hydrate all P001..P609 patients across ASHA001..ASHA061 preserving P001/P002/P031 fixtures."""
    if not dataset_path.exists():
        return

    rows: list[dict[str, str]] = []
    seen_pids: set[str] = set()
    with dataset_path.open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            pid = str(row.get("patient_id") or "").strip().upper()
            if pid and pid not in seen_pids:
                seen_pids.add(pid)
                rows.append(row)

    worker_ids = [f"ASHA{i:03d}" for i in range(1, max(1, worker_count) + 1)]
    total = len(rows)
    k = len(worker_ids)
    base_count = total // k
    remainder = total % k

    cursor = 0
    for idx, wid in enumerate(worker_ids):
        chunk_size = base_count + (1 if idx < remainder else 0)
        chunk = rows[cursor : cursor + chunk_size]
        cursor += chunk_size

        for row in chunk:
            pid = str(row.get("patient_id") or "").strip().upper()
            if not pid:
                continue
            if pid in store.patients:
                continue

            digits = "".join(ch for ch in pid if ch.isdigit())
            num = int(digits) if digits else 1
            first = _SYNTHETIC_FIRST_NAMES[(num - 1) % len(_SYNTHETIC_FIRST_NAMES)]
            surname = _SYNTHETIC_SURNAMES[((num - 1) // len(_SYNTHETIC_FIRST_NAMES)) % len(_SYNTHETIC_SURNAMES)]
            village = _SYNTHETIC_VILLAGES[(num - 1) % len(_SYNTHETIC_VILLAGES)]

            raw_week = str(row.get("gestational_age_weeks") or "").strip()
            try:
                gest_week = max(6, min(40, int(float(raw_week)))) if raw_week else 24 + (num % 14)
            except ValueError:
                gest_week = 24 + (num % 14)

            raw_age = str(row.get("mother_age_years") or "").strip()
            try:
                age_years = int(float(raw_age)) if raw_age else None
            except ValueError:
                age_years = None

            raw_parity = str(row.get("parity") or "").strip()
            try:
                parity_val = int(float(raw_parity)) if raw_parity else None
            except ValueError:
                parity_val = None

            raw_gravida = str(row.get("gravida") or "").strip()
            try:
                gravida_val = int(float(raw_gravida)) if raw_gravida else None
            except ValueError:
                gravida_val = None

            is_high_risk = str(row.get("high_risk") or "").strip().lower() == "yes"
            raw_anc = str(row.get("anc_visits") or "").strip()
            try:
                anc_count = int(float(raw_anc)) if raw_anc else 3
            except ValueError:
                anc_count = 3

            care_status = "flagged" if is_high_risk else ("follow-up" if anc_count < 4 else "routine")
            due_day = 19 + (num % 9)
            next_visit_date = f"2026-12-{due_day:02d}"
            edd_month = 1 + ((num + 1) % 5)
            edd_day = 10 + (num % 18)

            # Build strictly synthetic Model 2 vitals for evaluation diversity:
            # - P003: incomplete vitals (Model 2 vitals missing -> never invented)
            # - P009: outdated (>45d) measurements for staleness warning
            # - P010: normal vitals + clinical ANC visit threshold warning indicator
            # - Even/High-risk synthetic records: complete recent vitals matching risk tier
            vitals: dict[str, Any] = {}
            warning_list: list[str] = []
            if pid == "P003":
                # Deliberately omit vitals to verify honest missing_fields handling
                vitals = {"measurements_are_synthetic": True}
            elif pid == "P009":
                vitals = {
                    "systolic_bp": 124,
                    "diastolic_bp": 80,
                    "blood_sugar_mmol": 5.6,
                    "body_temp_f": 98.4,
                    "heart_rate_bpm": 80,
                    "haemoglobin_g_dl": 11.0,
                    "last_measured_at_utc": "2026-10-15T08:00:00Z",
                    "measurements_are_synthetic": True,
                }
            elif pid == "P010":
                warning_list = ["missed_anc_visit_threshold"]
                vitals = {
                    "systolic_bp": 122,
                    "diastolic_bp": 78,
                    "blood_sugar_mmol": 5.4,
                    "body_temp_f": 98.6,
                    "heart_rate_bpm": 82,
                    "haemoglobin_g_dl": 10.9,
                    "last_measured_at_utc": "2026-12-14T09:00:00Z",
                    "measurements_are_synthetic": True,
                }
            elif is_high_risk or num in (4, 6):
                warning_list = ["elevated_blood_pressure_history"]
                vitals = {
                    "systolic_bp": 144,
                    "diastolic_bp": 94,
                    "blood_sugar_mmol": 8.4,
                    "body_temp_f": 99.1,
                    "heart_rate_bpm": 96,
                    "haemoglobin_g_dl": 9.9,
                    "last_measured_at_utc": "2026-12-16T08:45:00Z",
                    "measurements_are_synthetic": True,
                }
            elif num <= 20:
                vitals = {
                    "systolic_bp": 116 + (num % 8),
                    "diastolic_bp": 74 + (num % 6),
                    "blood_sugar_mmol": round(4.8 + (num % 4) * 0.3, 1),
                    "body_temp_f": 98.4,
                    "heart_rate_bpm": 76 + (num % 8),
                    "haemoglobin_g_dl": 11.4,
                    "last_measured_at_utc": "2026-12-16T09:00:00Z",
                    "measurements_are_synthetic": True,
                }
            elif anc_count < 4:
                warning_list = ["low_anc_visit_count"]

            store.patients[pid] = {
                "full_name": f"{first} {surname} (Synthetic)",
                "village": village,
                "gestational_week": gest_week,
                "trimester": _derive_trimester(gest_week),
                "edd": f"2027-{edd_month:02d}-{edd_day:02d}",
                "assigned_asha_id": wid,
                "status": care_status,
                "next_visit": next_visit_date,
                "is_synthetic_demo": True,
                "age_years": age_years,
                "parity": parity_val,
                "gravida": gravida_val,
                "anc_visits_count": anc_count,
                "warning_indicators": warning_list,
                **vitals,
            }
            store.appointments.append(
                {
                    "appointment_code": f"APT-DEV-{pid}",
                    "patient_id": pid,
                    "date": next_visit_date,
                    "location": f"{village} Sub-Centre",
                    "assigned_asha_id": wid,
                    "status": "scheduled",
                    "notes": f"Routine ANC follow-up for {pid} (synthetic)",
                }
            )


def build_dev_synthetic_clinic_store() -> Stage1ApplicationDataStore:
    """Create strictly synthetic development clinic records for all ASHA workers and mothers."""
    store = Stage1ApplicationDataStore()
    store.patients = {
        "P001": {
            "full_name": "Anita Devi (Synthetic)",
            "village": "Rampur Central",
            "gestational_week": 28,
            "trimester": "Third Trimester",
            "edd": "2027-02-20",
            "assigned_asha_id": "ASHA001",
            "status": "routine",
            "next_visit": "2026-12-25",
            "is_synthetic_demo": True,
            "age_years": 30,
            "parity": 1,
            "gravida": 2,
            "anc_visits_count": 4,
            "systolic_bp": 118,
            "diastolic_bp": 76,
            "blood_sugar_mmol": 5.2,
            "body_temp_f": 98.4,
            "heart_rate_bpm": 78,
            "haemoglobin_g_dl": 11.2,
            "last_measured_at_utc": "2026-12-16T09:30:00Z",
            "warning_indicators": [],
            "measurements_are_synthetic": True,
        },
        "P002": {
            "full_name": "Meena Kumari (Synthetic)",
            "village": "Rampur North",
            "gestational_week": 32,
            "trimester": "Third Trimester",
            "edd": "2027-01-24",
            "assigned_asha_id": "ASHA001",
            "status": "flagged",
            "next_visit": "2026-12-19",
            "is_synthetic_demo": True,
            "age_years": 22,
            "parity": 1,
            "gravida": 1,
            "anc_visits_count": 4,
            "systolic_bp": 142,
            "diastolic_bp": 92,
            "blood_sugar_mmol": 8.1,
            "body_temp_f": 99.0,
            "heart_rate_bpm": 96,
            "haemoglobin_g_dl": 9.8,
            "last_measured_at_utc": "2026-12-15T10:15:00Z",
            "warning_indicators": [
                "elevated_blood_pressure_history",
                "missed_or_due_followup",
            ],
            "measurements_are_synthetic": True,
        },
        "P031": {
            "full_name": "Kavita Naik (Synthetic)",
            "village": "Nandpur Hamlet",
            "gestational_week": 22,
            "trimester": "Second Trimester",
            "edd": "2027-04-10",
            "assigned_asha_id": "ASHA004",
            "status": "routine",
            "next_visit": "2026-12-28",
            "is_synthetic_demo": True,
            "age_years": 24,
            "parity": 1,
            "gravida": 2,
            "anc_visits_count": 3,
            "systolic_bp": 116,
            "diastolic_bp": 74,
            "blood_sugar_mmol": 5.0,
            "body_temp_f": 98.4,
            "heart_rate_bpm": 78,
            "haemoglobin_g_dl": 11.5,
            "last_measured_at_utc": "2026-12-14T11:00:00Z",
            "warning_indicators": [],
            "measurements_are_synthetic": True,
        },
    }
    store.appointments = [
        {
            "appointment_code": "APT-DEV-001",
            "patient_id": "P001",
            "date": "2026-12-25",
            "location": "Rampur Sub-Centre",
            "assigned_asha_id": "ASHA001",
            "status": "scheduled",
            "notes": "Third-trimester antenatal check-up (synthetic)",
        },
        {
            "appointment_code": "APT-DEV-002",
            "patient_id": "P002",
            "date": "2026-12-19",
            "location": "Rampur North Anganwadi",
            "assigned_asha_id": "ASHA001",
            "status": "scheduled",
            "notes": "Follow-up blood pressure and haemoglobin review (synthetic)",
        },
    ]
    store.visits = [
        {
            "visit_id": "VIS-DEV-001",
            "patient_id": "P001",
            "visit_date": "2026-11-28",
            "visit_type": "clinic-anc",
            "visit_location": "Rampur Sub-Centre",
            "recorded_by": "ASHA001",
            "systolic_bp": 118,
            "diastolic_bp": 76,
            "weight_kg": 58.0,
            "haemoglobin_g_dl": 11.2,
            "observations": "Routine 25-week ANC visit; iron/folate adherence checked (synthetic).",
        },
        {
            "visit_id": "VIS-DEV-002",
            "patient_id": "P002",
            "visit_date": "2026-12-02",
            "visit_type": "home-visit",
            "visit_location": "Rampur North",
            "recorded_by": "ASHA001",
            "systolic_bp": 134,
            "diastolic_bp": 84,
            "observations": "Flagged for timely follow-up visit and repeat BP check (synthetic).",
        },
    ]
    store.reminders = [
        {
            "reminder_id": "REM-DEV-001",
            "patient_id": "P002",
            "title": "Follow-up BP and ANC review",
            "due_date": "2026-12-19",
            "status": "pending",
        }
    ]
    store.asha_connections = [
        {
            "request_id": "CON-DEV-001",
            "patient_id": "P001",
            "assigned_asha_id": "ASHA001",
            "asha_name": "Sunita Kumari (Synthetic)",
            "health_centre": "Rampur Sub-Centre",
            "status": "active",
        }
    ]
    _populate_dataset_cohort(store)
    return store


def seed_dev_clinic_sqlite_if_empty(adapter: "SqliteApplicationDataAdapter") -> int:
    """Seed an empty dev SQLite adapter with the synthetic cohort so ASHA queries work cleanly."""
    from agent.app.data.models import AppointmentDTO, PatientRecordDTO

    with adapter._lock:  # noqa: SLF001
        row = adapter._conn.execute("SELECT COUNT(*) AS cnt FROM patients").fetchone()  # noqa: SLF001
        if row and int(row["cnt"]) > 0:
            return 0

    store = build_dev_synthetic_clinic_store()
    now_iso = datetime.now(timezone.utc).isoformat()
    count = 0
    for pid, rec in store.patients.items():
        adapter.upsert_patient(
            PatientRecordDTO(
                patient_id=pid,
                full_name=str(rec.get("full_name", pid)),
                village=str(rec.get("village", "")),
                gestational_week=rec.get("gestational_week"),
                trimester=rec.get("trimester"),
                edd=rec.get("edd"),
                assigned_asha_id=str(rec.get("assigned_asha_id", "")),
                care_status=str(rec.get("status", "routine")),
                next_visit=str(rec.get("next_visit", "Pending")),
                updated_at_utc=now_iso,
                sync_status="synced",
                is_synthetic_demo=bool(rec.get("is_synthetic_demo", True)),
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
        )
        count += 1
    for apt in store.appointments:
        adapter.upsert_appointment(
            AppointmentDTO(
                appointment_code=str(apt.get("appointment_code", "")),
                patient_id=str(apt.get("patient_id", "")),
                date=str(apt.get("date", "")),
                location=str(apt.get("location", "")),
                assigned_asha_id=str(apt.get("assigned_asha_id", "")),
                status=str(apt.get("status", "scheduled")),
                notes=apt.get("notes"),
                updated_at_utc=now_iso,
                sync_status="synced",
            )
        )
    return count
