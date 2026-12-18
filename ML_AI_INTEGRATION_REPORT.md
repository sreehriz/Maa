# MOTHER — ML & Agentic AI Integration Report

**Date:** 2026-12-18

---

## 1. Architecture Overview (`agent/app/core/ml_bridge.py` & `agent/app/tools/ml_risk.py`)

Both existing experimental `.joblib` ML pipelines remain **100% untouched** (zero retraining, zero threshold changes, zero clinical validation claims):
- **Model 1 (`PatientHighRiskService`):** Features `("mother_age_years", "parity", "gravida", "anc_visits", "gestational_age_weeks")`.
- **Model 2 (`MaternalRiskService`):** Features `("Age", "SystolicBP", "DiastolicBP", "BS", "BodyTemp", "HeartRate")` with strict unit validation (`years`, `mmHg`, `mmol/L`, `F`, `bpm`) and `DiastolicBP < SystolicBP` check.

The unified backend FastAPI factory (`ml/api/app.py`) now injects `ml_services` (`MlServiceRegistry`) directly into `AgentOrchestrator`, and `AgentMlRiskBridge` connects:
- Structured clinical profile fields on `PatientRecordDTO` (`agent/app/data/models.py`, hydrated in `in_memory_adapter.py`, `sqlite_adapter.py`, and `dev_seed.py`)
- Latest recorded ANC visit vitals (`AntenatalVisitDTO`)
- Existing `ClinicalSafetyLayer` & `MlServiceRegistry`

Two new read-only ASHA/authorized-supervisor tools were registered in `build_conversational_tool_registry()` (keeping `build_default_tool_registry()` at its exact **13 baseline tools**, and expanding the full conversational registry cleanly from 19 to **21 tools**):
1. `get_cohort_risk_status` (`GetCohortRiskStatusTool`)
2. `get_patient_ml_risk` (`GetPatientMlRiskTool`)

---

## 2. Explicit Separation & Data Honesty Guarantees

Every ML response payload explicitly separates:
1. **Recorded Patient Measurements & Timestamp (`recorded_measurements`, `measured_at_utc`)**
2. **Data Gaps & Staleness (`missing_fields`, `measurements_are_outdated` when >30 days)** — verified on synthetic incomplete case `P003` (`status="incomplete_input"`, `predicted_label=None`, never fabricated) and stale case `P009` (`measurements_are_outdated=True`).
3. **Recorded Clinical Warning Indicators (`recorded_clinical_warnings`)** — shown independently of ML output (`P010` missed ANC visit flag).
4. **Experimental ML Predictions (`model_1_prediction`, `model_2_prediction`, `prediction_timestamp_utc`, `experimental_disclaimer`)** — verified on `P002` returning real Model 2 `"high risk"` with `142/92 mmHg`, blood sugar `8.1 mmol/L`, and non-diagnostic disclaimer.

## 3. Verified Results

- `agent/tests/test_agent_stage5_ml_integration.py` (`4/4 passed`): real Model 1/2 scoring, ordinal `"second patient"`, missing/outdated honesty, SQLite persistence, and cross-ASHA `P031` RBAC rejection.
- `ml/api/tests` (`5/5 passed`), `ml/integration/tests` (`7/7 passed`), `ml/tests` (`6/6 passed`).
- Live Gemini tool execution benchmark (`scripts/benchmark-realtime-voice.py`): `"Are any mothers at risk today?"` invoked `get_cohort_risk_status` cleanly across 10 assigned mothers (`TTFT=6777.9ms`, `total=8975.8ms`).
