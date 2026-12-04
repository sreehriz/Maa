# Mother ML — Dataset Cleaning & EDA Report

## Scope
This report covers the two uploaded files:
- `maternal_dataset.csv`
- `Maternal Health Risk Data Set.csv`

Original files were not modified. The outputs in this folder are separate working copies.

## 1. Dataset overview

### `maternal_dataset.csv`
- Shape: 609 rows × 13 columns
- Duplicate full rows: 0
- Unique patient IDs: 609
- Patient ID range: P001 to P609
- Target: `high_risk`
- Target counts: {'Yes': 379, 'No': 230}

Missing values:
birth_weight_grams    212
apgar_score           222

The missing values are in post-delivery outcome fields:
- `birth_weight_grams`: 212
- `apgar_score`: 222

These were deliberately NOT imputed. They are not required for the initial antenatal model candidate.

Potential consistency checks:
- `parity > gravida`: 25 records
- `gravida == 0`: 12 records
- `gestational_age_weeks < 28`: 1 record(s)

These values are flagged for source review, not automatically corrected.

### `Maternal Health Risk Data Set.csv`
- Shape: 1014 rows × 7 columns
- Missing values: 0
- Exact duplicate rows: 562
- Rows after exact duplicate removal: 452
- Target: `RiskLevel`
- Original target counts: {'low risk': 406, 'mid risk': 336, 'high risk': 272}
- Target counts after exact deduplication: {'low risk': 234, 'high risk': 112, 'mid risk': 106}

Important quality findings:
- `HeartRate = 7` occurs in 2 row(s). This is flagged as an anomalous value; it was not changed to an assumed value.
- After exact deduplication, 35 distinct measurement combinations have more than one `RiskLevel` label, involving 71 rows. 

This is important because identical inputs with different labels make supervised learning ambiguous.

## 2. Cleaning decisions

### Patient dataset
- Trimmed leading/trailing whitespace in text fields only.
- Preserved all 609 patient records and patient IDs.
- Preserved missing `birth_weight_grams` and `apgar_score` values as missing.
- Created an antenatal model candidate using:
  `mother_age_years`, `parity`, `gravida`, `anc_visits`, `gestational_age_weeks`.
- Retained `patient_id` only for traceability; it must not be used as a model feature.
- Excluded delivery/post-delivery fields from the antenatal candidate to reduce target leakage.

### Risk dataset
- Trimmed leading/trailing whitespace in text fields only.
- Created an audit copy with exact duplicate rows removed: 452 rows.
- Created a provisional model candidate by excluding:
  - 71 rows belonging to feature combinations with conflicting labels.
  - 1 row(s) with `HeartRate = 7`, flagged as anomalous.
- Provisional candidate size: 380 rows.
- Provisional target counts: {'low risk': 203, 'high risk': 101, 'mid risk': 76}.

The provisional candidate is for transparent experimentation, not a clinically validated dataset. Exclusions should be reviewed with the dataset owner/source before any deployment.

## 3. Model leakage cautions

For the patient dataset, do not use these fields for an antenatal prediction made before delivery:
- `delivery_mode`
- `baby_condition`
- `baby_sex`
- `birth_weight_grams`
- `apgar_score`

`admission_reason` also needs a clearly defined prediction time and clinical interpretation before deciding whether it is a valid input. It is excluded from the initial candidate.

For the risk dataset, all six numeric measurements are candidate predictors and `RiskLevel` is the target. However, the dataset's original source, measurement units and label-generation methodology should be verified. In particular, confirm units for `BS` and `BodyTemp` before interpreting predictions clinically.

## 4. Class balance

Patient dataset:
high_risk
Yes    379
No     230

Risk dataset, original:
RiskLevel
low risk     406
mid risk     336
high risk    272

Risk dataset, provisional candidate:
RiskLevel
low risk     203
high risk    101
mid risk      76

The provisional risk dataset has fewer records after deduplication and ambiguity filtering. Use stratified evaluation where feasible, and report per-class recall and F1 rather than accuracy alone.

## 5. Files generated

- `maternal_patient_cleaned_preserve_missing.csv`
- `patient_antepartum_model_candidate.csv`
- `risk_dataset_exact_deduplicated_audit.csv`
- `risk_conflicting_label_groups.csv`
- `risk_model_candidate_provisional.csv`
- `patient_high_risk_distribution.png`
- `risk_class_distribution_before_after_dedup.png`

## 6. Next steps before model training

1. Verify the provenance and definitions of both datasets.
2. Confirm the clinical meaning and units of `BS` and `BodyTemp`.
3. Review the 35 conflicting risk-label feature groups.
4. Review the anomalous heart-rate record.
5. Confirm whether the patient dataset's `high_risk` label is defined independently of delivery outcomes.
6. Then build reproducible preprocessing pipelines and train/test splits.
7. Compare models using stratified metrics, per-class recall, confusion matrices and calibration where appropriate.

**Safety note:** These datasets are suitable for educational ML experimentation only unless their provenance, consent, representativeness and clinical validity are independently established. Model outputs must not be treated as diagnosis or used to delay referral.
