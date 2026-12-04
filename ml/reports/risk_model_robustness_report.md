# Phase 4C — Random Forest Robustness & Model Safety Report

> **Experimental Status & Governance**: `ml/models/maternal_risk_level_model.joblib`, `maternal_dataset`, the held-out test set (`n = 76`), previous evaluation reports, and the Mother React/IndexedDB frontend were kept completely unchanged. Experimental variants live strictly in `ml/models/experimental/` and are **not clinically validated**.

---

## 1. Task 1 — Why Fold 4 High-Risk Recall Dropped to `52.94%` (`8 / 17` Missed)

Detailed row-by-row output: `ml/reports/fold4_error_analysis.csv`.

- In 5-fold stratified CV on `X_train` (`n = 304`), Fold 4 contained **17** `high risk` samples; **9** were classified correctly (`0.5294`) and **8** were missed (**6 predicted `mid risk`**, **2 predicted `low risk`**).
- **Evidence directly from the dataset** (training class medians: `high risk` `BS=11.0, SystolicBP=120, Age=32`; `mid risk` `BS=7.0, SystolicBP=120, Age=28`; `low risk` `BS=7.5, SystolicBP=105, Age=22`):
  - **2 cases resembled `low risk` profiles closely**:
    - Row `228` (`Age=60, BP=120/80, BS=7.8, BodyTemp=98, HR=75`): nearest training neighbor distance to `low risk` = **`0.0330`** vs `1.6532` to `high risk` (`P(low)=0.5838, P(high)=0.0886`).
    - Row `365` (`Age=40, BP=120/95, BS=7.0, BodyTemp=98, HR=70`): nearest distance to `low risk` = **`0.6559`** vs `1.3254` to `high risk` (`P(low)=0.5246, P(high)=0.1051`).
  - **4 cases (`rows 337, 237, 115, 135`) combined low/normal BP (`83–90 / 60–69 mmHg`) and normal blood sugar (`7.0–8.0`) with fever (`101–102 °F`)**, sitting nearest to `mid risk` or `low risk` neighbors (`nn_std_dist_mid = 0.0739–0.3478` vs `nn_std_dist_high = 0.7864–0.9832`) and receiving `P(mid) = 0.4654–0.6487`.
  - **2 borderline normal-BS/mild-hyperglycemia cases (`rows 106, 93`: `BS=9.0`, `BP=90–120/70`, `BodyTemp=98`)** also fell closest to `mid risk` / `low risk` training neighbors.
- **Root Cause**: Fold 4's recall drop is **not** a bug in CV splitting; it is driven by genuine **feature overlap in the 6-vital feature space**—these 8 `high risk` patients lacked the usual markers (`SystolicBP >= 140` or `BS >= 12.0`) that distinguished the 9 caught `high risk` Fold 4 rows, making them look virtually indistinguishable from `mid risk` / `low risk` rows given only these 6 measurements.

---

## 2. Task 2 — Why `9 / 15` Held-Out `mid risk` Cases Were Classified as `low risk`

Detailed row-by-row output: `ml/reports/mid_risk_error_analysis.csv`.

- **Pattern across all 9 misclassified `mid risk` test rows (`CM[1, 0] = 9`)**:
  - **9 / 9** had **afebrile temperature (`BodyTemp = 98.0 °F`)**, **normal/low blood sugar (`BS = 6.0–7.9`)**, and **non-hypertensive systolic BP (`90–120 mmHg`, diastolic `50–90 mmHg`)**.
  - **4 / 9** (`rows 81, 287, 74, 268`) had a nearest `low risk` training neighbor within **`0.0340–0.2379`** standardized Euclidean distance.
  - **4 / 9** (`rows 83, 268, 274, 362`) fell directly near the `low`/`mid` probability decision boundary (`|P(mid) - P(low)| <= 0.1059`).
  - Conversely, **5 of the 6** correctly predicted `mid risk` test rows (`rows 61, 317, 14, 137, 80`) exhibited either elevated fever (`BodyTemp = 100–101 °F`) or `SystolicBP = 130 mmHg`.
- **Systemic Across Cross-Validation Folds**: Yes—across all 5 training CV folds, `mid risk` recall remained low (`Fold 1: 0.3846`, `Fold 2: 0.1667`, `Fold 3: 0.5000`, `Fold 4: 0.4167`, `Fold 5: 0.5833`; mean **`0.4103`**), with **`23 / 61` (37.7%)** CV `mid risk` samples classified as `low risk`. In short, afebrile, normotensive `mid risk` profiles overlap heavily with `low risk` when summarized by these 6 variables alone.

---

## 3. Task 3 — Experimental Configurations Comparison

All 5 configurations were evaluated identically via **5-fold Stratified CV on `X_train` (`n = 304`)** plus one read-only pass on `X_test` (`n = 76`). Full table: `ml/reports/risk_model_experiment_comparison.csv`.

| Candidate | CV Acc (Mean ± SD) | CV Macro-F1 (Mean ± SD) | CV High-Risk Recall (Mean ± SD) | CV Mid-Risk Recall | Test Acc | Test Macro-F1 | Test High-Risk Recall | Test Mid-Risk Recall |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Existing RF (`depth=5, balanced`)** | **0.7601 ± 0.0463** | **0.6898 ± 0.0725** | **0.7809 ± 0.1506** | 0.4103 | 0.7763 | 0.7294 | **0.9500** | 0.4000 |
| RF `balanced` (full depth, 200 trees) | 0.7173 ± 0.0550 | 0.6530 ± 0.0589 | 0.7434 ± 0.1226 | 0.3949 | 0.7632 | 0.7306 | 0.9500 | 0.4667 |
| RF `balanced_subsample` (`depth=6`) | 0.7437 ± 0.0673 | 0.6588 ± 0.0934 | 0.7691 ± 0.1698 | 0.3295 | **0.8289** | **0.7929** | 0.9500 | **0.5333** |
| **CV-Tuned RF (`balanced, depth=5`)** | **0.7601 ± 0.0463** | **0.6898 ± 0.0725** | **0.7809 ± 0.1506** | 0.4103 | 0.7763 | 0.7294 | **0.9500** | 0.4000 |
| Logistic Regression (`balanced`) | 0.6481 ± 0.0897 | 0.5962 ± 0.0903 | 0.5963 ± 0.1926 | **0.4423** | 0.7105 | 0.6309 | 0.7500 | 0.2667 |

### Stability & Selection Conclusion
- **Did alternatives make the model more stable on CV?** **No.** Re-running broader training-CV GridSearchCV over `max_depth`, `min_samples_leaf`, `balanced`, `balanced_subsample`, and custom cost weights converged right back to `Existing RF (max_depth=5, class_weight='balanced', min_samples_leaf=1)`.
- Unconstrained depth (`full depth`) reduced CV accuracy (`0.7173`), Macro-F1 (`0.6530`), and high-risk recall (`0.7434`) due to overfitting small folds.
- Although `balanced_subsample (depth=6)` happened to score higher on the 76-row test split (`0.8289` accuracy, `0.5333` mid recall), its **training CV metrics were lower AND higher-variance** (`CV acc=0.7437 ± 0.0673`, `CV high_rec=0.7691 ± 0.1698`, `CV mid_rec=0.3295`). Switching to it based on `X_test` would constitute test-set overfitting.

---

## 4. Task 5 — Experimental Binary High-Risk Screening Threshold Trade-Off

Binary target defined on **training 5-fold out-of-fold probabilities (`n = 304`: `81` `high risk` positives, `223` `low/mid` negatives)** using the uncalibrated RF's `P(high risk)`. Visual plot: `ml/reports/plots/risk_screening_threshold_tradeoff.png`.

| Threshold `P(high risk) >= t` | Train OOF High-Risk Recall | Train OOF FPR | Train OOF Precision | Flagged Cases (`n / 304`) | Flagged % | Missed High-Risk (FN) |
|---:|---:|---:|---:|---:|---:|---:|
| `0.50` | 0.7284 | 0.0538 | 0.8310 | 71 / 304 | 23.4% | 22 |
| `0.40` | 0.7778 | 0.0852 | 0.7683 | 82 / 304 | 27.0% | 18 |
| `0.30` | 0.8148 | 0.1166 | 0.7174 | 92 / 304 | 30.3% | 15 |
| **`0.20`** | **0.9136** | 0.1659 | 0.6667 | 111 / 304 | 36.5% | 7 |
| **`0.15`** | **0.9506** | 0.2108 | 0.6210 | 124 / 304 | 40.8% | 4 |

- *(Read-only observational check on held-out `n=76` at `t=0.30`: `recall=0.9500`, `fpr=0.0179`, `precision=0.9500`, `20/76` flagged vs default `t=0.50`: `recall=0.8500`, `fpr=0.0000`, `17/76` flagged.)*
- **Operational Trade-Off**: Lowering an experimental secondary screening alert threshold from `0.50` → `0.20` raises training OOF sensitivity from `72.8%` to **`91.4%`** (reducing missed cases from `22` to `7`), while increasing non-high-risk flags from `12` (`5.4%` FPR) to `37` (`16.6%` FPR, `36.5%` overall workload). This threshold is **strictly experimental**, kept separate from the 3-class model, and **must not** be treated as a clinically approved cutoff.

---

## 5. Final Verdict & Need for Further Data Collection

1. **Overall Recommendation**: Retain the **existing `Random Forest (max_depth=5, class_weight='balanced')`** configuration as the strongest baseline on `risk_provisional_clean.csv`, accompanied by **Sigmoid (Platt) calibration** as the safest experimental probability improvement (`Macro Brier 0.1291 → 0.1173`).
2. **Is Further Data Collection Needed?**: **Yes — essential.** Both Fold 4 high-risk misses (`BS 7–9`, low BP `83–90`, fever `101–102 °F`) and `mid risk` ↔ `low risk` overlap (`9/15` missed `mid risk` test cases) arise from genuine lack of separable clinical predictors in the 6-variable CSV (`380` non-conflicting rows without patient IDs or clinical history). Meaningful stability gains require **larger, longitudinally identified clinical datasets** capturing additional predictors (gestational age, symptoms, edema/proteinuria, prior obstetric complications, verified Hb/glucose units) rather than further hyperparameter tweaking.
3. **Safety Guardrail**: Never deploy this model for diagnosis or treatment decisions, never let `low risk` or `mid risk` outputs suppress clinical danger signs, and keep the Mother frontend untouched until clinical validation and governance review are completed.
