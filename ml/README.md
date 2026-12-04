# Mother — Experimental Machine Learning Module (`ml/`)

> **Clinical Safety Notice:** All models in this directory are strictly experimental screening-support prototypes for academic BTech AIML & software engineering development. **Experimental ML screening result — requires review by a qualified healthcare professional.** They do not diagnose conditions, recommend treatments, or override ASHA danger-sign referral protocols.

---

## 1. Purpose of Both Models

Mother separates maternal health screening experimentation into **two completely independent supervised ML pipelines** tailored to two different datasets and clinical questions:

1. **Model 1 — Patient High-Risk Prediction (`patient_high_risk_model.joblib`)**
   - Predicts binary `high_risk` (`Yes` / `No`) from a mother's baseline antepartum demographics and pregnancy tracking features.
2. **Model 2 — Maternal Health Risk Classification (`maternal_risk_level_model.joblib`)**
   - Classifies vital-sign measurements into three tiers (`low risk`, `mid risk`, `high risk`).

These two models **never share features, rows, or target definitions**.

---

## 2. Dataset Descriptions

| Item | Model 1 (`maternal_dataset.csv`) | Model 2 (`Maternal Health Risk Data Set.csv`) |
|---|---|---|
| Raw Size | **609 rows × 13 columns** | **1,014 rows × 7 columns** |
| Patient ID | Yes (`P001`–`P609`), excluded from features | **None** (vital observations without IDs) |
| Target | `high_risk` (`Yes`: 379, `No`: 230) | `RiskLevel` (`low`: 406, `mid`: 336, `high`: 272) |
| Missing Values | `birth_weight_grams` (212), `apgar_score` (222) — post-delivery columns excluded | 0 missing values |

---

## 3. Feature Selection & Leakage Prevention

- **Model 1 Candidate Predictors**: `mother_age_years`, `parity`, `gravida`, `anc_visits`, `gestational_age_weeks`.
  - Excluded `patient_id` (non-predictive identifier) and delivery/post-delivery outcomes (`delivery_mode`, `baby_condition`, `baby_sex`, `birth_weight_grams`, `apgar_score`, `admission_reason`) so the classifier never cheats using outcomes known only after delivery.
- **Model 2 Predictors**: `Age`, `SystolicBP`, `DiastolicBP`, `BS`, `BodyTemp`, `HeartRate`.

---

## 4. Data Cleaning Decisions

Implemented reproducibly in `ml/src/data_prep/audit_and_clean.py` (never altering original CSVs):

- **Patient Dataset**: Preserved all **609** patients and original missing delivery metrics untouched (`patient_cleaned_preserved.csv`). Flagged **25** rows (`parity > gravida`), **12** (`gravida == 0`), and **1** (`gestational_age_weeks < 28`) for human review without auto-rewriting clinical entries.
- **Risk Dataset**:
  1. Removed **562 exact duplicate rows** (`risk_exact_dedup.csv`: **452 rows**), because leaving duplicate rows across train and test splits causes severe data leakage and unrealistic accuracy.
  2. Separated **35 measurement tuples (71 rows)** with conflicting labels (`risk_conflicting_labels_excluded.csv`) plus **1** deduplicated anomalous record with `HeartRate = 7` (**2** in raw CSV), producing the provisional **380-row** clean benchmark (`risk_provisional_clean.csv`).
  3. Reported sensitivity comparison against the 452-row table so exclusions are 100% transparent.

---

## 5. Preprocessing & Training Procedure

- Built with Scikit-learn `ColumnTransformer` + `Pipeline`:
  - `SimpleImputer(strategy="median")` in every pipeline so missing unseen values degrade gracefully.
  - `StandardScaler()` strictly inside the Logistic Regression pipeline (required for scale-sensitive linear coefficients; unnecessary for Decision Trees / Random Forests).
- **Zero Data Leakage**: Preprocessing scalers and imputers are fitted **only on the 80% stratified training set** (`random_state=42`).
- **Hyperparameter Tuning**: Executed via **5-fold `StratifiedKFold` `GridSearchCV`** strictly within the training split (never peeking at the 20% test set).

---

## 6. Algorithms & Evaluation Summary

Evaluated independently: **Logistic Regression**, **Decision Tree Classifier**, and **Random Forest Classifier**.

### Model 1 Results (`n = 122` test split)
| Model | Accuracy | Precision (Yes) | Recall (Yes) | F1-score (Yes) | ROC-AUC |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 0.9836 | 1.0000 | 0.9737 | 0.9867 | 0.9823 |
| Decision Tree | 0.9836 | 1.0000 | 0.9737 | 0.9867 | 0.9868 |
| **Random Forest (Selected)** | **0.9918** | **1.0000** | **0.9868** | **0.9934** | **1.0000** |

*Important Note:* `anc_visits` drives >91% of impurity importance because 370/370 rows with `anc_visits <= 3` in this hospital dataset carry `high_risk = Yes`. See `ml/reports/patient_model_report.md` for critical bias details.

### Model 2 Results (`n = 76` test split on 380-row clean candidate)
| Model | Accuracy | Macro Precision | Macro Recall | Macro F1 | `high risk` Recall |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 0.7105 | 0.6472 | 0.6234 | 0.6309 | 0.7500 |
| Decision Tree | 0.7895 | 0.7553 | 0.7175 | 0.7327 | 0.8500 |
| **Random Forest (Selected)** | **0.7763** | 0.7341 | **0.7264** | 0.7294 | **0.9500** |

*Why Random Forest Won Model 2:* Decision Tree missed **3** `high risk` cases (`85%` recall), whereas Random Forest caught **19/20** (`95%` recall, only `1` FN). See `ml/reports/risk_model_report.md`.

---

## 7. Reproducing Training & Running Tests

Run all commands from the project root (`c:\Users\sree6\.vscode\maternal-health`):

```bash
# 1. Install dependencies (Python 3.11+)
pip install -r ml/requirements.txt

# 2. Run data quality inspection & cleaning audit
python -m ml.src.data_prep.audit_and_clean

# 3. Train, tune, evaluate & export Model 1 & Model 2
python -m ml.src.patient_model.train_evaluate
python -m ml.src.risk_model.train_evaluate

# 4. Run sample synthetic CLI predictions
python -m ml.src.patient_model.predict --mother_age_years 28 --parity 1 --gravida 2 --anc_visits 2 --gestational_age_weeks 38
python -m ml.src.risk_model.predict --Age 34 --SystolicBP 145 --DiastolicBP 95 --BS 16.0 --BodyTemp 100.0 --HeartRate 88

# 5. Run automated model-loading & validation test suite
python -m unittest discover -s ml/tests -v
```

---

## 8. Known Limitations & Clinical Safety Rules

1. **Hospital Protocol Bias in Model 1**: High test accuracy reflects local label thresholds on `anc_visits <= 3`; external early-trimester mothers with few cumulative visits could be over-flagged.
2. **Moderate-Risk Confusion in Model 2**: `mid risk` has only 76 clean samples (`0.4286` F1) and frequently overlaps with `low risk`.
3. **No Longitudinal Patient Grouping in Model 2**: Source vitals lack patient IDs, so multiple visits per mother cannot be isolated strictly across train/test splits beyond exact deduplication.
4. **Safety & Pre-Integration Gates**:
   - Models must **never** alter real patient medical records or replace danger-sign protocols.
   - Outputs must always display: `"Experimental ML screening result — requires review by a qualified healthcare professional."`
   - Real-world use requires external prospective clinical validation, unit standardization (`BS` mmol/L vs `mg/dL`, `BodyTemp` °F vs °C), privacy governance, and clinical sign-off in Phase 5.
