# Report B: Model 2 — Maternal Health Risk Classification Evaluation

**Dataset**: `Maternal Health Risk Data Set.csv`
**Primary Evaluation Set**: `risk_provisional_clean.csv` (380 unique, non-conflicting records after removing 562 exact duplicates, 71 conflicting-label rows, and 1 anomalous `HeartRate = 7` record; 80/20 stratified split = 304 train / 76 test; `random_state=42`)
**Target Classes (`n=76` test split)**: `low risk` (41), `mid risk` (15), `high risk` (20)
**Predictors Used**: `Age`, `SystolicBP`, `DiastolicBP`, `BS`, `BodyTemp`, `HeartRate`

---

## 1. Model Comparison Table (Provisional Clean Test Set, `n = 76`)

| Model | Accuracy | Macro Precision | Macro Recall | Macro F1-score | Weighted F1-score | `high risk` Recall | `high risk` F1 | OvR ROC-AUC | High-Risk FN |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 0.7105 | 0.6472 | 0.6234 | 0.6309 | 0.6976 | 0.7500 | 0.7895 | 0.8181 | 5 |
| Decision Tree | **0.7895** | **0.7553** | 0.7175 | **0.7327** | **0.7853** | 0.8500 | 0.9189 | 0.8571 | 3 |
| **Random Forest** | 0.7763 | 0.7341 | **0.7264** | 0.7294 | 0.7713 | **0.9500** | **0.9500** | **0.8857** | **1** |

### Per-Class Breakdown (Selected Model: Random Forest)
| Class | Precision | Recall | F1-score | Support (`n`) |
|---|---:|---:|---:|---:|
| `low risk` | 0.7907 | 0.8293 | 0.8095 | 41 |
| `mid risk` | 0.4615 | 0.4000 | 0.4286 | 15 |
| `high risk` | **0.9500** | **0.9500** | **0.9500** | 20 |

### Why Random Forest Was Selected Over Decision Tree (Despite Lower Raw Accuracy)
- Decision Tree had slightly higher overall Accuracy (`0.7895` vs `0.7763`) and Macro-F1 (`0.7327` vs `0.7294`), **but missed 3 out of 20 `high risk` test cases (`Recall = 0.8500`)**.
- **Random Forest** (`class_weight='balanced'`, `max_depth=5`) achieved **`0.9500` Recall and `0.9500` F1 on `high risk` (missing only 1 high-risk case)** and the highest Multi-class OvR ROC-AUC (`0.8857`), aligning directly with maternal safety screening priorities.

---

## 2. Feature Influence & Interpretability (Non-Causal)

| Feature | Random Forest Impurity Importance | Random Forest Permutation Importance (Macro F1) | Logistic Regression High-Risk Coef |
|---|---:|---:|---:|
| `BS` (Blood Sugar) | **0.3406** | **0.1929** | **+1.0494** |
| `SystolicBP` | **0.2636** | **0.1014** | +0.4718 |
| `BodyTemp` | 0.1089 | 0.0816 | +0.5775 |
| `DiastolicBP` | 0.1049 | 0.0226 | +0.1333 |
| `Age` | 0.0961 | 0.0058 | -0.1251 |
| `HeartRate` | 0.0859 | -0.0234 | +0.1853 |

### Beginner-Friendly Explanation
- Across both tree ensembles and Logistic Regression, **blood sugar (`BS`)** and **systolic blood pressure (`SystolicBP`)** followed by **body temperature (`BodyTemp`)** provide the strongest discriminative signal between `high risk` and `low risk` profiles in this dataset.
- High permutation/impurity scores reflect statistical associations inside this sample—not proof of physiological causation or safe replacement for clinical diagnosis.

---

## 3. Sensitivity Analysis: Impact of Conflicting Labels (`452` Exact-Dedup Rows)

Evaluating the exact same pipelines on `risk_exact_dedup.csv` (452 rows, retaining the 71 conflicting-label rows + 1 `HeartRate = 7` record) demonstrates why conflicting supervision harms learning:

| Dataset Variant | Best `high risk` Recall | Best Macro-F1 | Best Accuracy |
|---|---:|---:|---:|
| Clean Non-Conflicting (`380` rows, `n=76` test) | **0.9500** (RF) | **0.7327** (DT) / 0.7294 (RF) | 0.7895 (DT) / 0.7763 (RF) |
| Exact Dedup w/ Conflicts (`452` rows, `n=91` test) | 0.7391 (DT) / 0.6957 (RF) | 0.5872 (RF) | 0.6923 (DT/RF) |

When identical measurements appear in training/test splits with contradictory labels (`35` feature groups), models lose ~20 percentage points in high-risk recall and ~15 points in macro-F1.

---

## 4. Honest Weaknesses & Clinical Error Analysis

1. **Weakness on `mid risk` (`F1 = 0.4286`, `Recall = 0.4000`)**:
   - In Random Forest, **9 out of 15** true `mid risk` test cases were misclassified as `low risk`. After deduplicating and excluding conflicting tuples, only **76** `mid risk` samples remained across the entire dataset (**15** in test), and their vital signs overlap heavily with `low risk`.
   - **Safety consequence**: An ASHA worker relying solely on this model might falsely reassure a `mid risk` mother whose prediction returned `low risk`.
2. **False Negative on `high risk` (`FN = 1`)**:
   - One true `high risk` sample was predicted as `mid risk` (`CM[2, 1] = 1`). Never allow any ML score to delay referral when clinical symptoms or abnormal danger signs are observed.
3. **Lack of Patient IDs & Unverified Units**:
   - Exact deduplication prevented identical-row train/test leakage, but multiple visits by the same mother with slightly different measurements could still span train and test splits because no `patient_id` exists. Units (`BS` mmol/L, `BodyTemp` °F) must be standardized before field use.

---

## 5. Saved Visualizations
- `ml/reports/plots/risk_class_distribution.png`
- `ml/reports/plots/risk_confusion_matrices.png`
- `ml/reports/plots/risk_model_comparison.png`
- `ml/reports/plots/risk_feature_importance.png`
