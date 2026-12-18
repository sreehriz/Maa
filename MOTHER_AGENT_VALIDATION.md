# MOTHER — Mother Portal Assistant Validation Report

**Date:** 2026-12-18
**Portal Role:** `MOTHER` (`MotherDbRecord` self-only identity via verified mobile login / dev bearer token)
**Agent Configuration:** `MOTHER_AGENT_CONFIG` (`agent/app/agents/mother_agent.py`)

---

## 1. Validated Capabilities

1. **Streaming Text + Warm Auto-Speech:**
   - Responses stream via `/api/assistant/message/stream` and speak automatically in a warm female voice (`en-IN-NeerjaNeural`, `ml-IN-SobhanaNeural`, `kn-IN-SapnaNeural`, `hi-IN-SwaraNeural`) with Markdown stripped and numbers preserved.
2. **Authorised Personal Workflows (`test_agent_stage6_7_asha_mother.py`, `test_agent_stage2_0_workflows.py`, `verify_asha_basic_commands.playwright.spec.ts`):**
   - `get_patient_profile` — Own pregnancy profile, week, trimester, EDD.
   - `list_appointments` — Own upcoming/past antenatal clinic appointments.
   - `check_appointment_availability` — Verified real clinic slots (no fabricated dates).
   - `schedule_appointment` / `reschedule_appointment` / `cancel_appointment` — Single-use confirmation token workflow before committing to persistent storage, verified end-to-end in Chromium Slot Picker UI (`APT-F1`).
   - `summarize_antenatal_visits`, `list_reminders`, `create_reminder`, `update_reminder`, `request_asha_connection` — Tested with duplicate-prevention and explicit confirmation on external actions.
3. **Self-Only RBAC & Clinical Boundaries:**
   - Mothers cannot query another mother (`P002` rejected when authenticated as `P001`) and cannot invoke ASHA-only tools such as `generate_daily_task_summary`, `get_cohort_risk_status`, or `get_patient_ml_risk` (`status="denied"`, verified in `test_agent_stage1.py` and `test_agent_stage6_7_asha_mother.py`).
   - Danger signs (e.g., bleeding, severe headache, blurred vision, reduced fetal movement) bypass LLM delay via `DangerSignRouter` (`status="escalated"`, immediate urgent referral banner).
   - Non-diagnostic rule enforced: never diagnoses, prescribes medications, alters doses, or declares a pregnancy safe.

## 2. Live Benchmark Summary (`mother_en_education` & `mother_ml_greeting`)

- English pregnancy nutrition turn: TTFT `1406.0 ms`, TTFA `4278.9 ms`, completed without hallucinated prescriptions.
- Malayalam supplement question: TTFT `1387.7 ms`, TTFA `7855.3 ms`, replied cleanly in native Malayalam script.
- Deterministic Mother E2E (`verify_asha_basic_commands.playwright.spec.ts`): Slot Picker -> Confirm Booking (`APT-F1`) -> Quick-Reply (`Remind me day before`) passed in `13.6s`.
