# Probability Calibration Report — Model 2 (Maternal Health Risk Classification)

> **Scope Notice**: All calibration fitting and Brier score comparisons were evaluated using **training-only 5-fold out-of-fold (OOF) cross-validation (`n = 304`)** so the held-out test set was never used to choose or tune calibration. Existing saved model `ml/models/maternal_risk_level_model.joblib` remains unchanged; experimental calibrated variants are saved under `ml/models/experimental/`.

---

## 1. Out-of-Fold Training Brier Score Comparison (`n = 304`)

*(Lower Brier score indicates better-calibrated probability estimates; range `[0.0, 1.0]`.)*

| Candidate Configuration | `low risk` OOF Brier | `mid risk` OOF Brier | `high risk` OOF Brier | Macro OOF Brier | Read-Only Test `high risk` Brier (`n=76`) |
|---|---:|---:|---:|---:|---:|
| **Uncalibrated Existing RF (`depth=5, balanced`)** | 0.1443 | 0.1581 | **0.0850** | 0.1291 | 0.0356 |
| **Sigmoid (Platt) Calibrated RF** | 0.1214 | **0.1450** | 0.0856 | **0.1173** | 0.0284 |
| **Isotonic Calibrated RF** | **0.1188** | 0.1490 | 0.0889 | 0.1189 | 0.0224 |

---

## 2. Calibration Findings & Evidence

1. **Are Existing Random Forest Probabilities Calibrated?**
   - **Partially.** Because the existing RF uses `class_weight="balanced"` (upweighting minority `high risk` and `mid risk` classes during tree splitting) and shallow depth (`max_depth=5`), predicted probabilities reflect class-balanced vote proportions rather than true empirical base rates.
   - Across `low risk` (`0.1443`) and `mid risk` (`0.1581`), OOF probabilities show moderate miscalibration due to overlap between normotensive/afebrile `mid risk` and `low risk` records.
   - For **`high risk`**, OOF Brier is **`0.0850`** (comparatively strong discrimination/ranking).

2. **Platt (Sigmoid) vs. Isotonic Comparison**:
   - **Sigmoid (Platt) scaling** reduced overall **Macro OOF Brier** from **`0.1291` → `0.1173`** (`-0.0118` improvement), notably improving `low risk` (`0.1443` → `0.1214`) and `mid risk` (`0.1581` → `0.1450`) while leaving `high risk` OOF Brier essentially unchanged (`0.0856` vs `0.0850`).
   - **Isotonic regression** slightly degraded `high risk` OOF Brier (`0.0889` vs `0.0850`) because isotonic regression is non-parametric and prone to step-function overfitting when fitted on small subsamples (`n = 304`, only `81` `high risk` rows).
   - *Conclusion*: **Sigmoid calibration** is safer than Isotonic on this sample size for multi-class probability accuracy, though **calibration alone cannot resolve Fold 4's feature-space overlap** where borderline `high risk` cases share identical/near-identical vitals with `low` or `mid` risk training records.

---

## 3. Reliability Plot & Saved Experimental Artifacts
- Reliability Curve: `ml/reports/plots/risk_probability_calibration.png`
- Experimental Sigmoid Pipeline: `ml/models/experimental/rf_sigmoid_calibrated.joblib`
- Experimental Isotonic Pipeline: `ml/models/experimental/rf_isotonic_calibrated.joblib`
