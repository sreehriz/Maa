# Mother — Phase 5A: ML Integration Architecture

> [!IMPORTANT]
> **Experimental Pre-Clinical Status:** All ML integration components under `ml/integration/` are modular architectural foundations only. Neither model is clinically validated, automatic clinical decision-making is disabled, and the Mother React/TypeScript frontend (`src/`), Dexie schema, and saved `.joblib` artifacts remain unmodified.

## 1. Architecture Overview & Service Isolation

Mother maintains two **strictly independent** experimental screening pipelines that never merge datasets, features, preprocessing logic, artifacts, or risk labels:

| Dimension | Service A — `PatientHighRiskService` | Service B — `MaternalRiskService` |
| :--- | :--- | :--- |
| **Source Dataset** | `maternal_dataset.csv` | `Maternal Health Risk Data Set.csv` |
| **Artifact Binary** | `ml/models/patient_high_risk_model.joblib` | `ml/models/maternal_risk_level_model.joblib` |
| **Metadata Provenance** | `ml/models/patient_high_risk_metadata.json` | `ml/models/maternal_risk_level_metadata.json` |
| **Ordered Input Features** | `mother_age_years`, `parity`, `gravida`, `anc_visits`, `gestational_age_weeks` | `Age`, `SystolicBP`, `DiastolicBP`, `BS`, `BodyTemp`, `HeartRate` |
| **Identifier Rule** | `patient_id` is identifier-only; never passed as a feature | `patient_id` is identifier-only; never passed as a feature |
| **Target Labels** | `Yes`, `No` | `high risk`, `mid risk`, `low risk` |
| **Documented CV Benchmark (5-fold training-only)** | Separate ANC/demographic screening task | Accuracy: 76.01% ± 4.63% · Macro-F1: 68.98% ± 7.25% · High-risk recall: 78.09% ± 15.06% · Mid-risk recall: 41.03% (heavy mid/low-risk overlap) |

```mermaid
flowchart LR
    UI["Future Mother / ASHA UI Hook (Not wired in Phase 5A)"] --> RBAC["Portal RBAC & PII-Free Audit (permissions.py)"]
    RBAC -->|MOTHER self / ASHA assigned| SVC_A["PatientHighRiskService (Model 1)"]
    RBAC -->|MOTHER self / ASHA assigned| SVC_B["MaternalRiskService (Model 2)"]

    SVC_A --> VAL_A["patient_high_risk_schema.py"]
    VAL_A -->|valid| JOB_A["patient_high_risk_model.joblib"]

    SVC_B --> VAL_B["maternal_risk_schema.py (Unit Check + Conversion)"]
    VAL_B -->|valid mmol/L & degF| JOB_B["maternal_risk_level_model.joblib"]

    JOB_A --> SAFE["ClinicalSafetyLayer (Danger Signs & Non-Diagnostic Guard)"]
    JOB_B --> SAFE
    VAL_A -->|incomplete / invalid| SAFE
    VAL_B -->|incomplete / invalid| SAFE

    SAFE --> RESP["PredictionResponse (experimental_flag=true, sync_status='local-only')"]
    RESP --> CACHE["OfflinePredictionCache / Future Dexie mlPredictions Store"]
```

## 2. Explicit Unit Alignment & Data-Provenance Guard

Inspecting `src/types/measurements.ts` against `Maternal Health Risk Data Set.csv` identified an active unit incompatibility that must never be silently guessed:

| Measurement | Mother Frontend (`src/types/measurements.ts`) | Model 2 Training Space (`Maternal Health Risk Data Set.csv`) | Integration Policy (`maternal_risk_schema.py`) |
| :--- | :--- | :--- | :--- |
| **Blood Sugar (`BS`)** | `mg/dL` | `mmol/L` | Explicit unit mandatory (`mg/dL` or `mmol/L`); `mg/dL` converts via `value / 18.0`; scale mismatches (`> 40 mmol/L` or `< 25 mg/dL`) rejected |
| **Body Temp (`BodyTemp`)** | `°C` | `°F` | Explicit unit mandatory (`C` or `F`); `°C` converts via `(C * 9/5) + 32`; scale mismatches (`< 50 F` or `> 50 C`) rejected |
| **Blood Pressure** | `mmHg` | `mmHg` | Requires explicit `mmHg` and `DiastolicBP < SystolicBP` |
| **Heart Rate** | `bpm` | `bpm` | Requires explicit `bpm` in `[35, 220]` (rejects dataset artifacts like `HeartRate = 7`) |
| **Unverified / Demo Records** | `estimated_demo` / `pending` / `isSynthetic: true` | N/A | Blocked by default (`status="incomplete_input"`) unless `allow_synthetic_demo=True` is explicitly set for isolated testing |

- **No silent imputation:** Missing or unverified measurements return `status="incomplete_input"` with exact `missing_fields` / `unverified_fields` rather than calling the scikit-learn `SimpleImputer` inside the `.joblib` pipeline.
- **No `patient_id` leakage:** Even if callers pass `patient_id` inside the payload, `validate_patient_high_risk_input` constructs `normalized_features` strictly from the 5 clinical/demographic keys.

## 3. Clinical Safety Layer (`ClinicalSafetyLayer`)

```mermaid
sequenceDiagram
    participant Caller as ASHA / Mother Portal
    participant Service as MaternalRiskService / PatientHighRiskService
    participant Schema as Strict Schema Validator
    participant Model as Saved .joblib Classifier
    participant Safety as ClinicalSafetyLayer

    Caller->>Service: predict(patient_id, actor, payload, reported_danger_signs)
    Service->>Service: check_patient_access(actor, patient_id)
    Service->>Schema: validate(..., allow_synthetic_demo=false)
    alt Missing or unverified vitals
        Schema-->>Service: incomplete_input (no silent imputation)
        Service->>Safety: evaluate(ml_predicted_label=None, reported_danger_signs)
    else Valid units & ranges
        Schema-->>Service: normalized_features (e.g., mg/dL -> mmol/L, C -> F)
        Service->>Model: predict + predict_proba (n_jobs=1)
        Model-->>Service: label + probabilities
        Service->>Safety: evaluate(ml_predicted_label, reported_danger_signs)
    end
    Safety-->>Service: SafetyAssessment(diagnosis=None, declares_patient_safe=False, protocol_override_applied)
    Service-->>Caller: PredictionResponse (experimental_not_clinically_validated, local-only)
```

Safety invariants enforced by `ml/integration/safety/clinical_safety_layer.py`:
1. **Protocol precedence:** Any caller-supplied approved obstetric danger sign (`reported_danger_signs`) sets `protocol_override_applied = True` and escalates immediate referral regardless of ML score.
2. **No invented thresholds:** `ClinicalSafetyLayer` evaluates explicit clinical danger-sign flags without hardcoding unapproved medical thresholds.
3. **Never clears a mother:** `declares_patient_safe` is typed `Literal[False]` across low, mid, and high screening results; `diagnosis` and `treatment_recommendation` remain `None`; `requires_clinician_review` is always `True`.

## 4. Offline-First Cache, RBAC & Privacy

- **Separate Storage:** `OfflinePredictionCache` (`ml/integration/offline_cache/local_cache_adapter.py`) and the companion Dexie blueprint (`ml/integration/offline_cache/dexie_ml_cache_contract.ts`) store versioned ML outputs (`model_version`, `dataset_source`, `timestamp_utc`, `experimental_flag: true`, `sync_status: "local-only"`) completely outside `patients`, `healthMeasurements`, and `ancVisits`.
- **Portal RBAC:** `AccessActorContext` enforces `MOTHER` (`actor_id == patient_id`), `ASHA_WORKER` (`patient_id in assigned_patient_ids`), and `SUPERVISOR`/`ADMIN` scoping on both scoring calls and offline cache reads.
- **PII-Redacted Audit Trail:** `build_redacted_audit_event` records `timestamp_utc`, `service_name`, `actor_role`, `actor_id`, `patient_id`, `status`, and `model_version`—never patient names, phone numbers, or vital measurements.

## 5. Module Layout

- `ml/integration/schemas/common_types.py` — `AccessActorContext`, `InputValidationResult`, `SafetyAssessment`, `PredictionResponse`
- `ml/integration/schemas/validation_helpers.py` — Shared finite-number, unit-token, and provenance checks
- `ml/integration/schemas/patient_high_risk_schema.py` — Model 1 input schema & obstetric consistency validator
- `ml/integration/schemas/maternal_risk_schema.py` — Model 2 strict unit validator & `mg/dL -> mmol/L`, `°C -> °F` converters
- `ml/integration/safety/clinical_safety_layer.py` — Non-diagnostic clinical protocol override guardrail
- `ml/integration/services/permissions.py` — Portal RBAC & PII-redacted audit events
- `ml/integration/services/base_prediction_service.py` — Shared service lifecycle (isolated artifacts/validators per subclass)
- `ml/integration/services/patient_high_risk_service.py` — Service A (`patient_high_risk_model.joblib`)
- `ml/integration/services/maternal_risk_service.py` — Service B (`maternal_risk_level_model.joblib`)
- `ml/integration/offline_cache/local_cache_adapter.py` — File-backed local-only cache with RBAC reads
- `ml/integration/offline_cache/dexie_ml_cache_contract.ts` — Future Dexie `mlPredictions` store & `/api/ml/v1/*` contract
- `ml/integration/tests/test_integration_architecture.py` — Automated integration & safety verification suite

## 6. Prerequisites Before Phase 5B (Frontend Exposure or Pilot Use)

1. **Clinical Protocol & Calibration Sign-Off:** Address the known `41.03%` mid-risk CV recall overlap and `78.09% ± 15.06%` high-risk fold variance with clinical domain reviewers.
2. **External Clinical Dataset Validation:** Validate both pipelines on real rural Indian ANC cohorts rather than synthetic or uncalibrated external benchmarks.
3. **Frontend Dexie Migration Review:** Add `mlPredictions` store (`DEXIE_ML_PREDICTIONS_INDEX_SPEC`), explicit experimental disclaimer banners, and ASHA danger-sign capture UI before wiring `/api/ml/v1/*` or client-side inference.
4. **Governance & Regulatory Clearance:** Confirm institutional approval for observational screening logs before any patient-facing display.
