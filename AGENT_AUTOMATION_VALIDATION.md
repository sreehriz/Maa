# MOTHER Conversational AI 2.0 — Agent Automation & Tool Validation Report

**Date:** 2026-12-18  
**LLM Runtime:** `gemini-2.5-flash` via OpenAI-compatible adapter (`agent/app/providers/llm/openai_compatible_provider.py`)

---

## 1. Preserved Baseline + New Conversational Workflow Tools

The baseline `build_default_tool_registry()` invariant of **13 approved tools** remains completely unchanged and passes all legacy Stage 1–4.7 tests (`test_01_baseline_13_tool_registry_remains_intact_while_orchestrator_has_v2_tools`, `test_01_tool_registry_inventory_complete_with_13_unique_tools`).

The Conversational AI 2.0 orchestrator (`build_conversational_tool_registry()`, **19 tools total**) adds **6 governed tools** wired directly to persistent `SQLite` and `InMemory` `ApplicationDataAdapter` implementations plus two-way browser Dexie synchronization (`applyVerifiedServerActionResult()` in `src/services/agentDataAdapter.ts`):

| Tool | Action Class | Allowed Roles | Verified Capabilities |
| :--- | :--- | :--- | :--- |
| `check_appointment_availability` | `READ` | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Queries verified clinic/PHC slots (`AppointmentSlotDTO` via `build_verified_clinic_slots()`); never fabricates slots. |
| `schedule_appointment` | `SENSITIVE_WRITE` (explicit `confirmation_token`) | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Persists verified booking into `appointments` + updates patient `next_visit`; prevents double-booking; syncs back to browser Dexie `MotherHealthcareDB`. |
| `reschedule_appointment` | `SENSITIVE_WRITE` (explicit `confirmation_token`) | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Updates verified `appointment_code` for own Mother or assigned ASHA patient cleanly. |
| `cancel_appointment` | `SENSITIVE_WRITE` (mandatory confirmation) | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Cancels verified `appointment_code` only after single-use token confirmation. |
| `generate_daily_task_summary` | `READ` | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Compiles overdue count, upcoming week count, priority follow-ups (`Priority Action Queue`), and pending reminders via `assemble_daily_task_summary()`. |
| `update_patient_record_notes` | `SENSITIVE_WRITE` (mandatory confirmation) | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Updates permitted coordination notes / next-visit labels on assigned mothers only with conflict checking. |

Every tool response includes structured `lifecycle_state` tracking: `planned`, `awaiting_confirmation`, `executing`, `completed`, `failed`, or `pending_external_delivery`.

---

## 2. Observed Regression & Live Validation Results

- **Python Agent Regression Suite (`python -m unittest discover -s agent/tests -v`):**
  - **120 tests discovered:** **115 passed**, **5 skipped** (optional live external LLM/voice tests skipped when `MOTHER_LLM_LIVE_TEST_ENABLED` is unset), **0 failures**, duration `45.835s`.
  - Includes `test_agent_stage2_0_workflows.py` (`3/3` passed), `test_agent_stage3_2_tools.py` (`4/4` passed), `test_agent_stage4_2_tools_exhaustive.py` (`2/2` passed), `test_agent_stage2_5_auth_security.py` (`6/6` passed), and `test_agent_stage2_5_browser_e2e.py` (`4/4` Chromium browser tests passed).
- **Python ML Regression Suites (Models & clinical safety boundaries untouched):**
  - `ml/api/tests`: **5 / 5 passed** (`0.491s`)
  - `ml/integration/tests`: **7 / 7 passed** (`4.214s`)
  - `ml/tests`: **6 / 6 passed** (`2.838s`)
- **Live Gemini 2.5 Flash Chromium E2E (`verify_asha_basic_commands.playwright.spec.ts` `ok 2`):**
  - Real `gemini-2.5-flash` + FastAPI on port `8038` + Vite preview on port `4198`: verified `ASHA024` (`P23x` assigned cohort), `ASHA001` (`Janaki Devi (P001)`, `identify_pending_followups`, `summarize_antenatal_visits`, `get_patient_profile`), and Malayalam language switch (`1.0m`, 0 API errors >= 400).
- **Deterministic Interactive Workflow E2E (`verify_asha_basic_commands.playwright.spec.ts` `ok 3`):**
  - Verified Mother (`P001`) Slot Picker -> `Select` -> `Explicit confirmation required before proceeding:` -> `Confirm & Proceed` -> Confirmed Appointment Card (`APT-F1`, `Completed & Saved`), plus ASHA Daily Task 4-metric card (`8.9s`).
