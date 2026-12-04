# Report A: Model 1 — Patient High-Risk Prediction Evaluation

**Dataset**: `maternal_dataset.csv` (`patient_model_ready.csv`, 609 rows; 80/20 stratified split = 487 train / 122 test; `random_state=42`)
**Target**: `high_risk` (`Yes`: 379 total / 76 test; `No`: 230 total / 46 test)
**Features Used**: `mother_age_years`, `parity`, `gravida`, `anc_visits`, `gestational_age_weeks`
**Identifier & Leakage Columns Excluded**: `patient_id`, `delivery_mode`, `baby_condition`, `baby_sex`, `birth_weight_grams`, `apgar_score`, `admission_reason`

---

## 1. Model Comparison Table (Held-Out Test Set, `n = 122`)

*(Metrics below are computed on `high_risk = 'Yes'` as the priority clinical class, alongside overall Accuracy, Macro-F1, Weighted-F1, and ROC-AUC.)*

| Model | Accuracy | Precision (Yes) | Recall (Yes) | F1-score (Yes) | Macro-F1 | ROC-AUC | Missed High-Risk (FN) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 0.9836 | 1.0000 | 0.9737 | 0.9867 | 0.9827 | 0.9823 | 2 |
| Decision Tree | 0.9836 | 1.0000 | 0.9737 | 0.9867 | 0.9827 | 0.9868 | 2 |
| **Random Forest** | **0.9918** | **1.0000** | **0.9868** | **0.9934** | **0.9913** | **1.0000** | **1** |

### Per-Class Breakdown (Selected Model: Random Forest)
- **`Yes` (High Risk, `n=76`)**: Precision `1.0000`, Recall `0.9868`, F1 `0.9934` (`TP=75`, `FN=1`).
- **`No` (Not High Risk, `n=46`)**: Precision `0.9787`, Recall `1.0000`, F1 `0.9892` (`TN=46`, `FP=0`).

### Selected Model & Reason
- **Selected Algorithm**: **Random Forest** (`max_depth=10`, `min_samples_leaf=1`, `class_weight=None` chosen by 5-fold Stratified CV within the 487-row training split).
- **Justification**: Achieved the highest `Yes` Recall (`0.9868`, missing only **1** high-risk mother vs **2** for Logistic Regression and Decision Tree), highest `Yes` F1 (`0.9934`), and highest ROC-AUC (`1.0000`), without any false-positive sacrifice on this split.

---

## 2. Feature Influence & Interpretability (Non-Causal)

| Feature | Random Forest Impurity Importance | Random Forest Permutation Importance (`Yes` F1 drop) | Logistic Regression Standardized Coef |
|---|---:|---:|---:|
| `anc_visits` | **0.9156** | **0.3626** | **-6.8358** |
| `mother_age_years` | 0.0408 | 0.0096 | +1.1795 |
| `gestational_age_weeks` | 0.0257 | -0.0030 | -1.1241 |
| `parity` | 0.0105 | 0.0037 | -0.8352 |
| `gravida` | 0.0075 | 0.0037 | +0.0910 |

### Beginner-Friendly Interpretation
- Lower `anc_visits` strongly pushes predictions toward `high_risk = Yes` (`-6.84` coefficient in Logistic Regression; `0.9156` Gini importance in Random Forest).
- **Critical Warning — Not Proof of Causality**: Cross-tabulating the source CSV shows **370 / 370** records with `anc_visits <= 3` were coded `high_risk = Yes`, while only **9 / 230** with `anc_visits == 4` and **0 / 9** with `anc_visits == 5` were `Yes`. Thus, the model mainly learned a hospital administrative rule linking fewer cumulative ANC visits to the high-risk flag.

---

## 3. False Positives, False Negatives & Dataset Limitations

1. **False Negatives (`FN = 1` in Random Forest, `FN = 2` in LR/DT)**:
   - Missing a truly high-risk mother is the costliest clinical screening failure because she may not receive timely referral or blood pressure monitoring. Notice all false negatives occur in the small subtle subgroup of mothers who had **4 ANC visits** yet were still labeled high-risk in the hospital register.
2. **False Positives (`FP = 0` on test split, likely higher externally)**:
   - Predicting `Yes` for a low-risk mother triggers an extra ASHA follow-up check. While manageable compared to missed emergencies, unnecessary alarms increase ASHA workload if early-pregnancy patients (who have only had 1–2 ANC visits so far) are flagged solely for low cumulative visit counts.
3. **Timing / External Validity Weakness**:
   - Because `anc_visits` in `maternal_dataset.csv` was recorded near admission/delivery (median gestation ~39 weeks), an ASHA worker registering a mother at **Week 12** with 1 ANC visit would be falsely flagged by any `anc_visits`-dominated classifier.
4. **Inconsistent Records Retained for Traceability**:
   - Contains **25** records where `parity > gravida` and **12** with `gravida == 0`; source provenance must be clarified before clinical deployment.

---

## 4. Saved Visualizations
- `ml/reports/plots/patient_class_distribution.png`
- `ml/reports/plots/patient_confusion_matrices.png`
- `ml/reports/plots/patient_model_comparison.png`
- `ml/reports/plots/patient_feature_importance.png`
