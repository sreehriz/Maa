"""Development-only synthetic clinic store seeder for local UAT & dev server.

All records here are 100% fictional synthetic placeholders matching
`PatientAssignmentRegistry` default allocations (`P001`–`P002` assigned to
`ASHA001`, and `P031` assigned to `ASHA004`). Never used in production mode.
"""

from __future__ import annotations

from agent.app.tools.base_tool import Stage1ApplicationDataStore


def build_dev_synthetic_clinic_store() -> Stage1ApplicationDataStore:
    """Create strictly synthetic development clinic records for Mother & ASHA flows."""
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
    return store
