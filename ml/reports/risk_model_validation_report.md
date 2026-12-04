# Validation Review Report — Model 2 (Maternal Health Risk Classification)

> **Scope & Integrity Statement**: This independent validation review evaluates the already-trained **Model 2 (`maternal_risk_level_model.joblib` — Random Forest)** and its candidate comparison baselines (`Logistic Regression`, `Decision Tree`, `Random Forest`) using the exact saved artifacts and held-out split (`random_state=42`). The held-out test set was **not** modified, touched during tuning, or used to retrain the model, and the Mother React/IndexedDB frontend remains untouched.

---

## 1. Exact Training and Testing Sample Counts

Source dataset used: `ml/datasets/processed/risk_provisional_clean.csv` (**380** distinct, non-conflicting records; 80/20 stratified split, `random_state=42`).

| Split | `low risk` | `mid risk` | `high risk` | Total Samples |
|---|---:|---:|---:|---:|
| **Training Set (`80%`)** | 162 | 61 | 81 | **304** |
| **Testing Set (`20%`)** | 41 | 15 | 20 | **76** |
| **Combined Clean Dataset** | **203** | **76** | **101** | **380** |

---

## 2. Complete Confusion Matrices for All Three Models (`n = 76` Held-Out Test Set)

Rows = **True Class**, Columns = **Predicted Class** (`low risk`, `mid risk`, `high risk`):

### A. Logistic Regression
| True \ Predicted | `low risk` | `mid risk` | `high risk` | Total |
|---|---:|---:|---:|---:|
| **`low risk`** | **35** | 4 | 2 | 41 |
| **`mid risk`** | 10 | **4** | 1 | 15 |
| **`high risk`** | 2 | 3 | **15** | 20 |

### B. Decision Tree
| True \ Predicted | `low risk` | `mid risk` | `high risk` | Total |
|---|---:|---:|---:|---:|
| **`low risk`** | **37** | 4 | 0 | 41 |
| **`mid risk`** | 9 | **6** | 0 | 15 |
| **`high risk`** | 0 | 3 | **17** | 20 |

### C. Random Forest (Selected Model)
| True \ Predicted | `low risk` | `mid risk` | `high risk` | Total |
|---|---:|---:|---:|---:|
| **`low risk`** | **34** | 6 | 1 | 41 |
| **`mid risk`** | 9 | **6** | 0 | 15 |
| **`high risk`** | 0 | 1 | **19** | 20 |

*(Confirmed: re-running `maternal_risk_level_model.joblib` on `X_test` reproduces `[[34, 6, 1], [9, 6, 0], [0, 1, 19]]` identically.)*

---

## 3. High-Risk Class One-vs-Rest Counts (`high risk` vs `not high risk`, `n = 76`)

| Model | TP (`high`→`high`) | FP (`low/mid`→`high`) | TN (`low/mid`→`low/mid`) | FN (`high`→`low/mid`) | Test `high risk` Recall | Test `high risk` F1 |
|---|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 15 | 3 | 53 | 5 | 0.7500 | 0.7895 |
| Decision Tree | 17 | 0 | 56 | 3 | 0.8500 | 0.9189 |
| **Random Forest** | **19** | **1** | **55** | **1** | **0.9500** | **0.9500** |

---

## 4. Verification of Zero Preprocessing, Feature-Selection & Tuning Leakage

Verified directly against `ml/src/risk_model/pipeline.py`, `ml/src/risk_model/train_evaluate.py`, and `ml/src/risk_model/validation_review.py`:
1. **Split-First Isolation**: `train_test_split(..., test_size=0.20, random_state=42, stratify=y)` executes **before** any `ColumnTransformer`, `SimpleImputer`, `StandardScaler`, or `GridSearchCV` fit.
2. **Preprocessing Fitting**: `SimpleImputer(strategy="median")` and `StandardScaler` reside inside the `sklearn.pipeline.Pipeline`, so both median statistics and scaling parameters are fitted strictly on `X_train` (and inside each fold of 5-fold CV when tuning).
3. **Feature Selection**: All 6 raw physiological variables (`Age`, `SystolicBP`, `DiastolicBP`, `BS`, `BodyTemp`, `HeartRate`) from `Maternal Health Risk Data Set.csv` were retained via domain definition prior to seeing test outcomes; held-out `permutation_importance` was used solely for post-hoc interpretability reporting, never for feature selection.
4. **Hyperparameter Tuning**: `GridSearchCV` used 5-fold `StratifiedKFold` strictly inside the **304-row training split** to choose `RandomForestClassifier(class_weight='balanced', max_depth=5, min_samples_leaf=1)`. `X_test` and `y_test` were touched only once for final scoring.

---

## 5. Verification Against Duplicate / Identical-Feature Train–Test Leakage

Automated set-intersection checks executed by `ml/src/risk_model/validation_review.py`:
- **Exact feature-tuple overlaps (`X_train` ∩ `X_test`)**: **0**
- **Full `(features, label)` tuple overlaps (`train` ∩ `test`)**: **0**
- **Duplicate feature tuples within `X_train`**: **0**
- **Duplicate feature tuples within `X_test`**: **0**

**Remaining Methodological Limitation**: Because the original `Maternal Health Risk Data Set.csv` contains **no `patient_id` column**, identical feature rows were eliminated cleanly, **but** non-identical measurements belonging to the same mother taken on different days (e.g., SystolicBP `120` on visit 1 and `122` on visit 2) cannot be grouped by patient across train and test splits.

---

## 6. Stratified 5-Fold Cross-Validation Strictly on Training Data (`n = 304`)

Evaluated using fixed best hyperparameters via 5-fold `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` strictly inside the 304 training samples (~60–61 validation rows/fold, ~16–17 `high risk` rows/fold):

| Model | Accuracy (Mean ± SD) | Macro-F1 (Mean ± SD) | High-Risk Recall (Mean ± SD) | High-Risk F1 (Mean ± SD) |
|---|---:|---:|---:|---:|
| Logistic Regression | 0.6481 ± 0.0897 | 0.5962 ± 0.0903 | 0.5963 ± 0.1926 | 0.6452 ± 0.1352 |
| Decision Tree | 0.7402 ± 0.0208 | 0.6779 ± 0.0381 | 0.7184 ± 0.1257 | 0.7559 ± 0.0601 |
| **Random Forest** | **0.7601 ± 0.0463** | **0.6898 ± 0.0725** | **0.7809 ± 0.1506** | **0.7745 ± 0.0816** |

### Per-Fold Breakdown for Selected Random Forest
| Fold | Validation `n` (`high risk` `n`) | Accuracy | Macro-F1 | High-Risk Recall | High-Risk F1 |
|---|---:|---:|---:|---:|---:|
| Fold 1 | 61 (16) | 0.7705 | 0.7067 | 0.8125 | 0.8125 |
| Fold 2 | 61 (16) | 0.7049 | 0.5924 | **0.9375** | 0.7143 |
| Fold 3 | 61 (16) | 0.7869 | 0.7374 | 0.8125 | 0.8667 |
| Fold 4 | 61 (17) | 0.7213 | 0.6413 | **0.5294** | 0.6667 |
| Fold 5 | 60 (16) | 0.8167 | 0.7712 | 0.8125 | 0.8125 |

---

## 7. Stability Assessment of Random Forest High-Risk Recall

- **Finding — Moderate Stability Across 4 Folds, Noticeable Dip in Fold 4**:
  - In **4 out of 5** training CV folds (Folds 1, 2, 3, 5), Random Forest achieves high and consistent `high risk` recall (`0.8125`, `0.9375`, `0.8125`, `0.8125`).
  - However, **Fold 4 drops to `0.5294` (`9/17`)**, yielding a CV mean of **`0.7809`** and a relatively large standard deviation (**`±0.1506`**, min `0.5294`, max `0.9375`).
- **Interpretation**:
  - While Random Forest still clearly outperforms Decision Tree (`0.7184 ± 0.1257`) and Logistic Regression (`0.5963 ± 0.1926`) on average high-risk recall, **the `0.9500` (`19/20`) test-set recall is near the upper end of expected performance due to small sample counts (`20` high-risk rows in `n=76` test, `16–17` per CV fold) and borderline overlapping vitals.**
  - Therefore, the model should be presented honestly as achieving **`95%` test-split high-risk recall with `78.1% ± 15.1%` 5-fold training CV recall**, not assumed to generalize at 95% everywhere without larger multi-centre training data.

---

## 8. False-Positive and False-Negative Implications in Maternal Screening

1. **False Negatives (`FN = 1` on test set; `1` `high risk` predicted as `mid risk`)**:
   - **Clinical risk**: A false negative means a mother facing potentially severe complications (e.g., severe hypertension, gestational hyperglycemia/ketoacidosis, or sepsis-related tachycardia/fever) is flagged lower than `high risk`. In rural ASHA workflows, delayed escalation or missed referral can lead to preventable morbidity or mortality.
   - **Operational rule**: Notice also that **9/15** `mid risk` test mothers were predicted as `low risk`. Therefore, ASHA protocols must **never** treat a `low risk` or `mid risk` ML score as permission to ignore danger signs, symptoms, or abnormal vital readings.
2. **False Positives (`FP = 1` `low risk` predicted as `high risk`; `6` `low risk` predicted as `mid risk`)**:
   - **Operational cost**: A false positive prompts an extra ASHA follow-up check, repeat BP/glucose measurement, or PHC nurse verification. In maternal screening, a low rate of false positives (`FP = 1 / 56` non-high-risk test cases) is clinically acceptable compared to missing a high-risk mother, **provided** workers communicate calmly without inducing unnecessary panic and refer consistently for confirmatory clinical evaluation.
