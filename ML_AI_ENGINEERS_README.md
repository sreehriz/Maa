   # Mother — AI & ML Engineering Handoff (`ML_AI_ENGINEERS_README.md`)

   **Status:** Experimental Pre-Clinical Prototype — **Integrated End-to-End through Phase 5B (Dev/Research Build Only)**  
   **Critical Notice:** Neither ML pipeline is clinically validated. Automatic clinical decision-making is disabled, and all predictions require review by a qualified healthcare professional.

   ---

   ## Table of Contents

   1. [Executive Status Summary (Phases 4A → 5B)](#1-executive-status-summary-phases-4a--5b)
   2. [Two Strictly Separated ML Pipelines](#2-two-strictly-separated-ml-pipelines)
   3. [Data Auditing, Cleaning & Leakage Prevention](#3-data-auditing-cleaning--leakage-prevention)
   4. [Training, Cross-Validation, Robustness & Calibration Metrics](#4-training-cross-validation-robustness--calibration-metrics)
      - [4.1 Model 1 — Patient High-Risk Prediction (`maternal_dataset.csv`)](#41-model-1--patient-high-risk-prediction-maternal_datasetcsv)
      - [4.2 Model 2 — Maternal Health Risk Classification (`Maternal Health Risk Data Set.csv`)](#42-model-2--maternal-health-risk-classification-maternal-health-risk-data-setcsv)
      - [4.3 Fold 4 Error Analysis, Mid-Risk Overlap & Calibration Findings](#43-fold-4-error-analysis-mid-risk-overlap--calibration-findings)
   5. [Phase 5A: Modular ML Integration Layer (`ml/integration/`)](#5-phase-5a-modular-ml-integration-layer-mlintegration)
   6. [Phase 5B: FastAPI Backend, RBAC & React/Dexie Integration](#6-phase-5b-fastapi-backend-rbac--reactdexie-integration)
   7. [Known Limitations, Technical Blockers & Clinical Validation Roadmap](#7-known-limitations-technical-blockers--clinical-validation-roadmap)
   8. [Developer Runbook & Test Suite Verification](#8-developer-runbook--test-suite-verification)

   ---

   ## 1. Executive Status Summary (Phases 4A → 5B)

   | Phase | Scope | Current Status | Key Files |
   | :--- | :--- | :--- | :--- |
   | **Phase 4A** | Dataset auditing, deduplication, anomaly & leakage isolation | **Complete** (original CSVs untouched) | [audit_and_clean.py](ml/src/data_prep/audit_and_clean.py), [data_quality_report.md](ml/reports/data_quality_report.md) |
   | **Phase 4B** | Independent training, 5-fold CV tuning & test evaluation of LR / DT / RF | **Complete** (`Random Forest` selected for both) | [ml/src/patient_model/](ml/src/patient_model/train_evaluate.py), [ml/src/risk_model/](ml/src/risk_model/train_evaluate.py) |
   | **Phase 4C** | Validation audit, Fold 4 & Mid-Risk overlap root-cause, OOF Brier calibration | **Complete** (calibration kept in `experimental/`) | [validation_review.py](ml/src/risk_model/validation_review.py), [robustness_review.py](ml/src/risk_model/robustness_review.py) |
   | **Phase 5A** | Strict schemas, unit converters, `ClinicalSafetyLayer`, RBAC, offline cache contract | **Complete** (`7/7` integration tests pass) | [ml/integration/](ml/integration/README.md) |
   | **Phase 5B** | FastAPI API (`ml/api/`), server-side RBAC, TS client, Dexie v5 store, ASHA profile UI | **Complete** (`5/5` API tests, `tsc`, `vite build` pass) | [ml/api/app.py](ml/api/app.py), [ExperimentalMlScreeningSection.tsx](src/components/asha/ExperimentalMlScreeningSection.tsx) |
   | **Clinical Pilot / Prod** | Prospective Indian ANC cohort validation, real server OAuth2/JWT auth, clinician calibration | **Blocked / Pending** | See [Section 7](#7-known-limitations-technical-blockers--clinical-validation-roadmap) |

   ---

   ## 2. Two Strictly Separated ML Pipelines

   Mother **never merges datasets, feature spaces, preprocessing pipelines, or target labels** between the two screening tasks:

   | Dimension | Pipeline A — `patient_high_risk_model` | Pipeline B — `maternal_risk_level_model` |
   | :--- | :--- | :--- |
   | **Task** | Binary antenatal history high-risk screening | 3-class maternal vital-sign risk classification |
   | **Source Dataset** | `maternal_dataset.csv` (SHA-256 prefix `53ffa275`) | `Maternal Health Risk Data Set.csv` (SHA-256 prefix `a1f70257`) |
   | **Saved Artifact** | [patient_high_risk_model.joblib](ml/models/patient_high_risk_model.joblib) | [maternal_risk_level_model.joblib](ml/models/maternal_risk_level_model.joblib) |
   | **Metadata JSON** | [patient_high_risk_metadata.json](ml/models/patient_high_risk_metadata.json) | [maternal_risk_level_metadata.json](ml/models/maternal_risk_level_metadata.json) |
   | **Ordered Features** | `mother_age_years`, `parity`, `gravida`, `anc_visits`, `gestational_age_weeks` | `Age`, `SystolicBP`, `DiastolicBP`, `BS` (`mmol/L`), `BodyTemp` (`°F`), `HeartRate` (`bpm`) |
   | **Excluded Leakage** | `patient_id`, `delivery_mode`, `baby_condition`, `baby_sex`, `birth_weight_grams`, `apgar_score`, `admission_reason` | N/A (`patient_id` absent from source CSV) |
   | **Target Classes** | `["No", "Yes"]` | `["high risk", "low risk", "mid risk"]` |
   | **API Endpoint** | `POST /api/ml/patient-high-risk/predict` | `POST /api/ml/maternal-risk/predict` |
   | **Service Class** | `PatientHighRiskService` | `MaternalRiskService` |

   ---

   ## 3. Data Auditing, Cleaning & Leakage Prevention

   Implemented reproducibly in [ml/src/data_prep/audit_and_clean.py](ml/src/data_prep/audit_and_clean.py) under `ml/datasets/processed/`:

   1. **`maternal_dataset.csv` (609 rows × 13 cols):**
      - Preserved all 609 rows (`Yes`: 379, `No`: 230) in `patient_cleaned_preserved.csv` / `patient_model_ready.csv`.
      - Flagged domain anomalies for human review without silently mutating them: `25` rows with `parity > gravida`, `12` with `gravida == 0`, and `1` with `gestational_age_weeks < 28`.
      - Stratified split: **487 train / 122 test** (`random_state=42`).
   2. **`Maternal Health Risk Data Set.csv` (1,014 rows × 7 cols):**
      - Removed **562 exact duplicate rows** first (`risk_exact_dedup.csv`: **452 rows**), preventing identical vitals tuples from leaking across train and test splits.
      - Separated **35 conflicting feature groups (71 rows)** carrying identical vitals with contradictory labels (`risk_conflicting_labels_excluded.csv`) plus **1** deduplicated corrupted entry with `HeartRate = 7` (**2** in raw CSV).
      - Resulting clean modeling candidate: **380 rows** (`low risk`: 203, `high risk`: 101, `mid risk`: 76) -> stratified split of **304 train (`low`: 162, `mid`: 61, `high`: 81) / 76 test (`low`: 41, `mid`: 15, `high`: 20)**.
      - Verified `0` feature-tuple overlap and `0` row overlap between `train` and `test` splits in [risk_validation_review.json](ml/reports/risk_validation_review.json).
   3. **Zero-Leakage Fit Rule:** `SimpleImputer(strategy="median")` and Logistic Regression `StandardScaler` live inside scikit-learn `Pipeline` / `ColumnTransformer` objects fitted strictly on training folds (`StratifiedKFold` 5-fold `GridSearchCV`), never touching test rows.

   ---

   ## 4. Training, Cross-Validation, Robustness & Calibration Metrics

   ### 4.1 Model 1 — Patient High-Risk Prediction (`maternal_dataset.csv`)

   Evaluated on `n = 122` held-out test set ([patient_high_risk_metadata.json](ml/models/patient_high_risk_metadata.json)):
   - **Selected Model:** `RandomForestClassifier(max_depth=10, min_samples_leaf=1)`
   - **Test Accuracy:** `99.18%` (`0.9918`)
   - **High-Risk (`Yes`) Precision / Recall / F1:** `100.00%` (`1.0`) / `98.68%` (`0.9868`) / `99.34%` (`0.9934`)
   - **Macro F1:** `99.13%` (`0.9913`) · **ROC-AUC:** `1.0`
   - **Confusion Matrix (`[No, Yes]`):** TN `46`, FP `0`, FN `1`, TP `75`

   > **Known Bias Warning:** >91% of impurity importance rests on `anc_visits` because all `370/370` records with `anc_visits <= 3` in this hospital dataset carry `high_risk = Yes`. This reflects local label heuristics rather than causal physiology; early-trimester mothers with few cumulative visits can be falsely flagged as high-risk.

   ### 4.2 Model 2 — Maternal Health Risk Classification (`Maternal Health Risk Data Set.csv`)

   Evaluated on `n = 76` held-out test set ([maternal_risk_level_metadata.json](ml/models/maternal_risk_level_metadata.json), [risk_validation_review.json](ml/reports/risk_validation_review.json)):
   - **Selected Experimental Candidate:** `RandomForestClassifier(max_depth=5, min_samples_leaf=1, class_weight="balanced")`
   - **Held-Out Test Metrics (`n = 76`):**
   - Accuracy: `77.63%` · Macro-F1: `72.94%` · Macro OvR ROC-AUC: `88.57%`
   - `high risk` (`n = 20`): Precision `95.00%`, Recall `95.00%` (`19/20`, `1` FN, `1` FP), F1 `95.00%`
   - `mid risk` (`n = 15`): Precision `46.15%`, Recall `40.00%`, F1 `42.86%`
   - `low risk` (`n = 41`): Precision `79.07%`, Recall `82.93%`, F1 `80.95%`
   - Confusion Matrix (`rows = true [low, mid, high]`):
      - `low risk`: `[34, 6, 1]`
      - `mid risk`: `[9, 6, 0]` (9 of 15 `mid risk` cases predicted `low risk`)
      - `high risk`: `[0, 1, 19]`
   - **Training-Only 5-Fold Stratified CV (`n = 304`):**
   - Accuracy: `76.01% ± 4.63%`
   - Macro-F1: `68.98% ± 7.25%`
   - `high risk` Recall: `78.09% ± 15.06%` — per-fold: `[0.8125, 0.9375, 0.8125, 0.5294, 0.8125]`
   - `high risk` F1: `77.45% ± 8.16%`
   - `mid risk` Recall: `41.03%`

   ### 4.3 Fold 4 Error Analysis, Mid-Risk Overlap & Calibration Findings

   Documented in [risk_model_robustness_report.md](ml/reports/risk_model_robustness_report.md) and [probability_calibration_report.md](ml/reports/probability_calibration_report.md):
   - **Fold 4 Variance (`52.94%` recall, `8/17` missed `high risk`):** Borderline `high risk` rows in Fold 4 had normotensive BP (`~120/80`) or non-elevated `BS` overlapping directly with `mid` and `low risk` feature regions (e.g., training medians for `high risk` `[120/80, BS=11.0]` vs `mid risk` `[120/70, BS=7.0]` vs `low risk` `[105/75, BS=7.5]`).
   - **Mid-to-Low Overlap:** `9/15` test `mid risk` samples and consistent CV fractions were classified as `low risk` because these 6 scalar vitals cannot separate moderate obstetric risk when glucose/BP sit near normal ranges.
   - **Probability Calibration (`n = 304` 5-fold OOF Brier scores):**
   - Existing uncalibrated RF Macro OOF Brier: `0.1291` (`high risk` `0.0850`)
   - Sigmoid (Platt) Calibrated RF (`ml/models/experimental/rf_sigmoid_calibrated.joblib`): Macro OOF Brier `0.1173` (`high risk` `0.0856`) — safer than Isotonic (`0.1189`) on `n = 304`, though calibration cannot resolve underlying feature overlap. Existing production-candidate `.joblib` artifacts were kept unchanged.

   ---

   ## 5. Phase 5A: Modular ML Integration Layer (`ml/integration/`)

   Provides framework-agnostic runtime isolation, schema enforcement, unit alignment, and safety guardrails:

   1. **Strict Schema & Unit Validation** ([patient_high_risk_schema.py](ml/integration/schemas/patient_high_risk_schema.py), [maternal_risk_schema.py](ml/integration/schemas/maternal_risk_schema.py), [validation_helpers.py](ml/integration/schemas/validation_helpers.py)):
      - **Unit Mismatch Guard:** Mother's frontend/IndexedDB (`src/types/measurements.ts`) records blood sugar in **`mg/dL`** and body temperature in **`°C`**, whereas Model 2 expects **`mmol/L`** and **`°F`**. Model 2 rejects missing/wrong units and scale mismatches (e.g., `BS > 40 mmol/L` or `< 25 mg/dL`, `BodyTemp < 50 °F` or `> 50 °C`) and converts explicitly via `mg/dL / 18.0 -> mmol/L` and `(°C * 9/5) + 32 -> °F`.
      - **No Silent Imputation:** Missing measurements or unverified `estimated_demo` / `pending` / `isSynthetic: true` entries return `status="incomplete_input"` by default (`allow_synthetic_demo=False`) instead of calling scikit-learn's internal imputer.
      - **Domain Bounds:** Rejects `HeartRate = 7` (bounds `[35, 220]`), `DiastolicBP >= SystolicBP`, `parity > gravida`, booleans/NaNs/Inf, and never forwards `patient_id` as a predictor.
   2. **Clinical Safety Guardrail (`ClinicalSafetyLayer`)** ([clinical_safety_layer.py](ml/integration/safety/clinical_safety_layer.py)):
      - Never emits diagnoses (`diagnosis=None`), treatment recommendations (`treatment_recommendation=None`), or patient clearance (`declares_patient_safe=False` typed `Literal[False]`).
      - Evaluates caller-supplied approved obstetric danger-sign flags without hardcoding unapproved medical thresholds; any active danger sign sets `protocol_override_applied=True` and escalation guidance regardless of ML risk label.
   3. **RBAC & PII-Free Audit Trail** ([permissions.py](ml/integration/services/permissions.py)):
      - Enforces `MOTHER` (`actor_id == patient_id`), `ASHA_WORKER` (`patient_id in assigned_patient_ids`), and `SUPERVISOR`/`ADMIN`.
      - Audit logs store timestamps, actor ID/role, `patient_id`, status, and `model_version` only—zero names, phone numbers, or vital signs.
   4. **Windows Inference Note:** [base_prediction_service.py](ml/integration/services/base_prediction_service.py) sets `n_jobs = 1` in memory after loading `.joblib` pipelines to avoid Python 3.11 Windows multiprocessing worker stalls during inference.

   ---

   ## 6. Phase 5B: FastAPI Backend, RBAC & React/Dexie Integration

   ```
   React UI (ExperimentalMlScreeningSection.tsx)
      │  ├── Danger-sign toggle ──► Immediate referral protocol banner (0 ms, no ML wait)
      │  ├── navigator.onLine === false ──► Explicit "Unavailable Offline" + readable local Dexie history
      │  └── Online ──► mlApiClient.ts (/api/ml/* via Vite proxy -> FastAPI :8000)
      │                     ├── POST /api/ml/dev-auth/session (Dev-only HMAC bridge)
      │                     ├── POST /api/ml/patient-high-risk/predict (Model 1)
      │                     └── POST /api/ml/maternal-risk/predict     (Model 2)
      ▼
   Dexie v5 Store (`mlPredictions`) ◄── Isolated from `mothers`, `latestMeasurements`, `antenatalVisits`
   ```

   - **FastAPI Backend (`ml/api/`):**
   - `POST /api/ml/patient-high-risk/predict`, `POST /api/ml/maternal-risk/predict`, `GET /api/ml/health`, `GET /api/ml/models`, `POST /api/ml/dev-auth/session`.
   - Server-side `PatientAssignmentRegistry` ([ml/api/auth.py](ml/api/auth.py)) reconstructs `ASHA001`–`ASHA061` assignments directly from `maternal_dataset.csv`; Pydantic `extra="forbid"` rejects spoofed client `assigned_patient_ids` fields (`422`), cross-patient queries return `403`, missing/invalid bearer tokens return `401`, and broken artifacts return sanitized `503` responses with zero filesystem path disclosure.
   - **Frontend Client & Persistence:**
   - [src/services/mlApiClient.ts](src/services/mlApiClient.ts) (volatile in-memory bearer token, cleared on logout, AbortController timeout, structured handling for `200`/`403`/`422`/`503`/offline/network failures).
   - [src/repositories/mlPredictionRepository.ts](src/repositories/mlPredictionRepository.ts) persists screening results in Dexie's `mlPredictions` store (`origin: "server-api"`, `syncStatus: "local-only"`) enforcing `assertCanReadPatient` / `assertCanMutatePatient`.
   - [src/components/asha/ExperimentalMlScreeningSection.tsx](src/components/asha/ExperimentalMlScreeningSection.tsx) is embedded in [MotherProfilePage.tsx](src/pages/asha/MotherProfilePage.tsx) and includes unit availability checklists, separate Model 1 / Model 2 tabs, explicit synthetic demo testing opt-in, immediate danger-sign precedence, disclaimer banners, and prediction history.

   ---

   ## 7. Known Limitations, Technical Blockers & Clinical Validation Roadmap

   | Blocker / Limitation | Impact | Required Fix Before Pilot / Production |
   | :--- | :--- | :--- |
   | **1. `MockAuthService` Client Auth** | Frontend lacks server-verified passwords or SMS OTPs; `/api/ml/dev-auth/session` accepts dev portal roles. | Replace `/api/ml/dev-auth/session` with server-issued OAuth2/JWT or Supabase Auth tokens + central database role/assignment verification. |
   | **2. Mid-Risk Overlap & Fold 4 Variance** | Model 2 CV `mid risk` recall is `41.03%` and Fold 4 `high risk` recall dropped to `52.94%`. | Collect larger longitudinal maternal cohorts with richer obstetric features (gestational age, Hb, proteinuria, oedema, prior history, maternal IDs for `GroupKFold`). |
   | **3. Model 1 `anc_visits <= 3` Confounding** | Hospital retrospective dataset encodes ANC visit counts as a strong proxy for `high_risk = Yes`. | Re-train on prospective visit-time antenatal records stratified by trimester so early-gestation mothers are not systematically over-flagged. |
   | **4. No Patient Longitudinal IDs in Model 2 CSV** | Exact deduplication removes identical tuples (`562` removed), but near-duplicate visits from the same person cannot be grouped across folds. | Enforce mandatory unique patient/visit IDs in training datasets and switch CV to `StratifiedGroupKFold`. |
   | **5. No Offline Browser ML Runtime** | Predictions require the Python FastAPI server (`joblib`/`scikit-learn`). | Either keep server-only API with explicit offline banner (current design) or export verified ONNX models to `onnxruntime-web` with parity tests before claiming offline inference. |
   | **6. Multi-Worker Database Sync** | Newly registered mothers in browser IndexedDB (e.g., `P610`) are unknown to the stateless Python CSV registry until backend patient sync exists. | Connect FastAPI auth/assignment lookups to a shared backend EHR database (PostgreSQL/Supabase). |

   ---

   ## 8. Developer Runbook & Test Suite Verification

   Run all verification commands from workspace root:

   ```powershell
   # 1. Run all Python ML, Integration Architecture, and FastAPI suites (18 tests total)
   python -m unittest discover -s ml/api/tests -v
   python -m unittest discover -s ml/integration/tests -v
   python -m unittest discover -s ml/tests -v

   # 2. Verify TypeScript strict types and Vite production bundle
   .\node_modules\.bin\tsc.cmd --noEmit
   npm.cmd run build

   # 3. Start Full-Stack Development Servers
   python -m uvicorn ml.api.app:app --host 127.0.0.1 --port 8000
   npm.cmd run dev -- --port 5173
   ```

   ### Latest Recorded Verification Snapshot
   - **FastAPI Suite (`ml/api/tests`):** `5/5` passed (`0.899s`)
   - **Phase 5A Integration Suite (`ml/integration/tests`):** `7/7` passed (`5.962s`)
   - **Model Artifacts & CLI Suite (`ml/tests`):** `6/6` passed (`5.413s`)
   - **TypeScript & Vite Build:** `tsc --noEmit` exited `0`; `vite build` exited `0` (`✓ 2351 modules transformed`)
   - **Additional Docs:** See [ml/README.md](ml/README.md), [ml/integration/README.md](ml/integration/README.md), and [ml/api/README.md](ml/api/README.md) for deep-dive module specifications.
