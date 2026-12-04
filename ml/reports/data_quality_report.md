# Mother ML — Data Quality & Cleaning Report

## 1. Overview & Source Integrity

Two independent datasets were inspected and processed for separate machine learning tasks:

1. **Patient High-Risk Prediction Dataset**: `maternal_dataset.csv`
   - SHA-256: `53ffa2755c4b3f64e695d6d34b107e04a5700d050e5a4ff9198a688e888c2018`
   - Shape: **609 rows × 13 columns**
2. **Maternal Health Risk Classification Dataset**: `Maternal Health Risk Data Set.csv`
   - SHA-256: `a1f7025719f84715096e0d1f95ae2e56b57809b9b15449e1836c96a7d976ae9b`
   - Shape: **1,014 rows × 7 columns**

Original raw CSV files were kept **strictly unchanged**. All cleaning, deduplication, exclusion, and preprocessing steps were executed on isolated working copies inside `ml/datasets/processed/`. The two datasets were **never merged**.

---

## 2. Dataset 1: `maternal_dataset.csv` Quality Audit

### 2.1 Structure & Class Balance
- **Unique patient IDs**: 609 (`P001`–`P609`), **0** exact duplicate rows.
- **Target column**: `high_risk`
  - `Yes`: **379** (62.2%)
  - `No`: **230** (37.8%)

### 2.2 Missing Values & Preserved Fields
- `birth_weight_grams`: **212 missing** (documented in `Data_Dictionary.pdf` as blank for stillbirths / not recorded).
- `apgar_score`: **222 missing** (blank for stillbirths / not recorded).
- All five antepartum candidate features (`mother_age_years`, `parity`, `gravida`, `anc_visits`, `gestational_age_weeks`) and `high_risk` have **0 missing values**.
- Missing delivery-outcome fields were **deliberately preserved untouched** in `patient_cleaned_preserved.csv` and excluded from Model 1 features—never imputed synthetically.

### 2.3 Consistency Review & Leakage Controls
- Potential source inconsistencies flagged (not auto-corrected) in `patient_cleaned_preserved.csv`:
  - `parity > gravida`: **25 records**
  - `gravida == 0`: **12 records**
  - `gestational_age_weeks < 28`: **1 record**
- **Excluded leakage & identifier columns**:
  - `patient_id` (unique identifier only; never fed to model).
  - Post-delivery outcomes (`delivery_mode`, `baby_condition`, `baby_sex`, `birth_weight_grams`, `apgar_score`) excluded so an antenatal prediction model never leaks delivery-time outcomes.
  - `admission_reason` excluded because source documentation does not confirm whether it was recorded before or at delivery admission.
- **Important label-protocol note**: Cross-tabulation shows that **370/370** mothers with `anc_visits <= 3` carry `high_risk = Yes`, whereas only **9/230** mothers with `anc_visits == 4` and **0/9** with `anc_visits == 5` are labeled `Yes`. Therefore `anc_visits` strongly mirrors a hospital classification rule rather than purely biological antepartum risk.

---

## 3. Dataset 2: `Maternal Health Risk Data Set.csv` Quality Audit

### 3.1 Structure & Class Balance Across Cleaning Stages
- **Raw CSV**: **1,014 rows × 7 columns** (`Age`, `SystolicBP`, `DiastolicBP`, `BS`, `BodyTemp`, `HeartRate`, `RiskLevel`), **0 missing values**.
  - Raw targets: `low risk`: **406**, `mid risk`: **336**, `high risk`: **272**.
- **Exact Duplicate Removal**: **562 exact duplicate rows** removed → **452 unique `(features, label)` rows** saved in `risk_exact_dedup.csv`.
  - Deduplicated targets: `low risk`: **234**, `high risk`: **112**, `mid risk`: **106**.
  - *Why removed*: Keeping 562 exact duplicates causes severe train/test data leakage if identical records appear in both splits, artificially inflating test scores.
- **Conflicting-Label Groups & Anomalies Excluded for Provisional Model Candidate**:
  - **35 distinct vital-sign tuples** (involving **71 rows** in the 452-row audit table) carry contradictory `RiskLevel` labels (e.g., identical inputs labeled both `low risk` and `high risk`), exported for review in `risk_conflicting_labels_excluded.csv`.
  - **HeartRate = 7** appears in **2 rows** in raw CSV (**1 row** after exact deduplication), flagged as physiologically implausible and excluded rather than silently replaced with an assumed pulse rate.
  - **Provisional Clean Candidate (`risk_provisional_clean.csv`)**: **380 rows** (`low risk`: **203**, `high risk`: **101**, `mid risk`: **76**).

### 3.2 Cleaning Strategy Limitations
1. **No Patient Identifier**: The dataset does not contain a `patient_id`. Even after removing exact duplicate tuples, repeated visits by the same woman with slightly altered vitals cannot be grouped into patient-level splits.
2. **Impact on `mid risk`**: Removing exact duplicates and conflicting tuples reduced `mid risk` disproportionately (from **336** rows raw to **76** rows in the provisional clean set), making `mid risk` harder to separate from borderline `low risk` / `high risk` rows.
3. **Unit Verification Required**: `BS` appears on a `6.0–19.0` mmol/L scale and `BodyTemp` on `98.0–103.0` °F; units must be standardized/verified before external clinical use.
