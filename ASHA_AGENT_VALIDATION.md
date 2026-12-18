# MOTHER — ASHA Worker Assistant Validation Report

**Date:** 2026-12-18
**Portal Role:** `ASHA_WORKER` (`ASHA_AGENT_CONFIG`, `agent/app/agents/asha_agent.py`)

---

## 1. Validated Capabilities

1. **Assigned Cohort & Operations:**
   - Hydrated synthetic dev cohort across all 61 ASHA workers (`ASHA001`–`ASHA061`, patients `P001`–`P609`) verified for both `ASHA024` (returning `P231..`) and `ASHA001` (`P001..P010`) in live Gemini + FastAPI Playwright E2E (`task-4824`, `44.5s`).
   - Verified `search_assigned_mothers`, `get_patient_profile`, `identify_pending_followups`, `summarize_antenatal_visits`, `prepare_followup_plan`, `generate_daily_task_summary`, `record_antenatal_visit` (confirmed save verified in store), `prepare_referral_draft`, and `update_patient_record_notes`.
2. **ML Risk Screening & Ordinal Context (`test_agent_stage5_ml_integration.py`):**
   - `get_cohort_risk_status` screens every assigned mother through both existing ML models (`PatientHighRiskService` Model 1 & `MaternalRiskService` Model 2) via `AgentMlRiskBridge` (`agent/app/core/ml_bridge.py`).
   - `get_patient_ml_risk` explains recorded vitals, clinical warning flags, missing fields, >30-day stale measurements, prediction timestamp, and recommended ASHA steps.
   - Contextual ordinal resolution (`ClarificationEngine.resolve_ordinal_patient_reference` + `ConversationSession.last_patient_list`): `"Tell me more about the second patient"` resolves cleanly from the previous ordered list while still re-validating assignment through `PermissionGateway`.
3. **ASHA Clinical Knowledge & Monitoring Q&A (`test_agent_stage6_7_asha_mother.py`):**
   - Added ASHA home-visit documentation and ML screening interpretation entries in `agent/app/knowledge/sources/approved_app_guide.json` and tightened `ApprovedKnowledgeRepository` keyword filtering so clinical monitoring questions (e.g., high BP monitoring) do not falsely pull generic app glossary definitions or falsely trigger active emergency escalation.
4. **Strict RBAC Enforcement:**
   - Unassigned patients (e.g., `ASHA001` requesting `P031`, assigned to `ASHA004`) fail closed with `DataAccessDeniedError` / `status="denied"`.
   - Supervisors never receive implicit access without `supervisor_explicitly_authorized=True`.
   - Frontend E2E verified zero interruptions (`"Browser speech synthesis was interrupted."` count `0`), live Malayalam switching (`ml-IN-SobhanaNeural`), and ML cohort/detail interactive cards (`task-4824`).
