"""Phase 4C Robustness, Error Analysis, Calibration, and Threshold Screening Review.

Strictly preserves:
- ml/models/maternal_risk_level_model.joblib (read-only)
- held-out test split (never used for tuning or threshold selection)
- existing evaluation reports & React frontend
"""

from __future__ import annotations

import joblib
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV, calibration_curve
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    make_scorer,
    precision_score,
    recall_score,
)
from sklearn.model_selection import (
    GridSearchCV,
    StratifiedKFold,
    cross_val_predict,
    cross_validate,
    train_test_split,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from ml.src.common.io_utils import (
    DATASETS_PROCESSED_DIR,
    MODELS_DIR,
    PLOTS_DIR,
    REPORTS_DIR,
    load_json,
    save_json,
)
from ml.src.data_prep.audit_and_clean import RISK_FEATURES, RISK_TARGET
from ml.src.risk_model.pipeline import build_risk_preprocessor
from ml.src.risk_model.train_evaluate import CLASS_LABELS, RANDOM_STATE

EXPERIMENTAL_MODELS_DIR = MODELS_DIR / "experimental"


def _std_distances_by_class(
    X_ref: pd.DataFrame, y_ref: pd.Series, X_query: pd.DataFrame
) -> dict[str, list[float]]:
    """Compute nearest standardized Euclidean distance from each query point to each class."""
    scaler = StandardScaler()
    X_ref_s = scaler.fit_transform(X_ref)
    X_q_s = scaler.transform(X_query)

    dists: dict[str, list[float]] = {}
    for cls in CLASS_LABELS:
        cls_points = X_ref_s[y_ref.values == cls]
        min_d = []
        for row_vec in X_q_s:
            diff = cls_points - row_vec
            d = np.sqrt(np.sum(diff * diff, axis=1))
            min_d.append(round(float(np.min(d)), 4))
        dists[cls] = min_d
    return dists


def analyze_fold4_and_midrisk(
    X_train: pd.DataFrame,
    y_train: pd.Series,
    X_test: pd.DataFrame,
    y_test: pd.Series,
    existing_model: Pipeline,
) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Reproduce Fold 4 misses cleanly & examine test/CV mid-risk misclassifications."""
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    base_rf = Pipeline(
        steps=[
            ("preprocessor", build_risk_preprocessor(scale_numeric=False)),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=120,
                    max_depth=5,
                    min_samples_leaf=1,
                    class_weight="balanced",
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                ),
            ),
        ]
    )

    fold4_rows: list[dict] = []
    mid_to_low_by_fold: list[dict] = []

    for fold_idx, (tr_idx, val_idx) in enumerate(cv.split(X_train, y_train), start=1):
        X_f_tr, y_f_tr = X_train.iloc[tr_idx], y_train.iloc[tr_idx]
        X_f_val, y_f_val = X_train.iloc[val_idx], y_train.iloc[val_idx]

        fold_pipe = clone(base_rf)
        fold_pipe.fit(X_f_tr, y_f_tr)
        preds = fold_pipe.predict(X_f_val)
        probs = fold_pipe.predict_proba(X_f_val)
        classes = list(fold_pipe.classes_)

        cm_fold = confusion_matrix(y_f_val, preds, labels=CLASS_LABELS)
        mid_support = int((y_f_val == "mid risk").sum())
        mid_as_low = int(cm_fold[1, 0])
        mid_correct = int(cm_fold[1, 1])
        mid_to_low_by_fold.append(
            {
                "fold": fold_idx,
                "mid_support": mid_support,
                "mid_correct": mid_correct,
                "mid_predicted_low": mid_as_low,
                "mid_recall": round(mid_correct / max(1, mid_support), 4),
            }
        )

        if fold_idx == 4:
            high_mask = (y_f_val == "high risk").values
            X_f4_high = X_f_val.iloc[high_mask]
            y_f4_high = y_f_val.iloc[high_mask]
            preds_high = preds[high_mask]
            probs_high = probs[high_mask]

            nn_dists = _std_distances_by_class(X_f_tr, y_f_tr, X_f4_high)
            for i in range(len(X_f4_high)):
                row = X_f4_high.iloc[i]
                orig_idx = int(X_f4_high.index[i])
                d_low = nn_dists["low risk"][i]
                d_mid = nn_dists["mid risk"][i]
                d_high = nn_dists["high risk"][i]
                nearest_cls = min(
                    [("low risk", d_low), ("mid risk", d_mid), ("high risk", d_high)],
                    key=lambda kv: kv[1],
                )[0]

                fold4_rows.append(
                    {
                        "dataset_row_index": orig_idx,
                        **{col: row[col] for col in RISK_FEATURES},
                        "actual_label": str(y_f4_high.iloc[i]),
                        "predicted_label": str(preds_high[i]),
                        "is_missed_high_risk": bool(preds_high[i] != "high risk"),
                        "prob_low_risk": round(
                            float(probs_high[i, classes.index("low risk")]), 4
                        ),
                        "prob_mid_risk": round(
                            float(probs_high[i, classes.index("mid risk")]), 4
                        ),
                        "prob_high_risk": round(
                            float(probs_high[i, classes.index("high risk")]), 4
                        ),
                        "nn_std_dist_low": d_low,
                        "nn_std_dist_mid": d_mid,
                        "nn_std_dist_high": d_high,
                        "nearest_train_class": nearest_cls,
                    }
                )

    df_fold4 = pd.DataFrame(fold4_rows).sort_values(
        ["is_missed_high_risk", "prob_high_risk"], ascending=[False, True]
    )
    df_fold4.to_csv(REPORTS_DIR / "fold4_error_analysis.csv", index=False)

    # Task 2: Inspect all 15 held-out mid-risk cases from existing saved model
    test_preds = existing_model.predict(X_test)
    test_probs = existing_model.predict_proba(X_test)
    test_classes = list(existing_model.classes_)

    mid_mask = (y_test == "mid risk").values
    X_test_mid = X_test.iloc[mid_mask]
    preds_mid = test_preds[mid_mask]
    probs_mid = test_probs[mid_mask]
    nn_test_dists = _std_distances_by_class(X_train, y_train, X_test_mid)

    mid_rows: list[dict] = []
    for i in range(len(X_test_mid)):
        row = X_test_mid.iloc[i]
        p_low = float(probs_mid[i, test_classes.index("low risk")])
        p_mid = float(probs_mid[i, test_classes.index("mid risk")])
        p_high = float(probs_mid[i, test_classes.index("high risk")])
        margin = p_mid - p_low

        mid_rows.append(
            {
                "dataset_row_index": int(X_test_mid.index[i]),
                **{col: row[col] for col in RISK_FEATURES},
                "actual_label": "mid risk",
                "predicted_label": str(preds_mid[i]),
                "misclassified_as_low": bool(preds_mid[i] == "low risk"),
                "prob_low_risk": round(p_low, 4),
                "prob_mid_risk": round(p_mid, 4),
                "prob_high_risk": round(p_high, 4),
                "prob_margin_mid_minus_low": round(margin, 4),
                "near_low_mid_boundary": bool(abs(margin) <= 0.15),
                "nn_std_dist_low": nn_test_dists["low risk"][i],
                "nn_std_dist_mid": nn_test_dists["mid risk"][i],
                "nn_std_dist_high": nn_test_dists["high risk"][i],
            }
        )

    df_mid = pd.DataFrame(mid_rows).sort_values(
        ["misclassified_as_low", "prob_margin_mid_minus_low"], ascending=[False, True]
    )
    df_mid.to_csv(REPORTS_DIR / "mid_risk_error_analysis.csv", index=False)

    # Class summaries on X_train for evidence-grounded comparison
    class_medians = (
        pd.concat([X_train, y_train], axis=1)
        .groupby(RISK_TARGET)[RISK_FEATURES]
        .median()
        .round(2)
        .to_dict(orient="index")
    )

    return df_fold4, df_mid, {
        "mid_to_low_by_fold": mid_to_low_by_fold,
        "train_class_medians": class_medians,
    }


def _score_candidate(
    name: str,
    pipe: Pipeline,
    X_train: pd.DataFrame,
    y_train: pd.Series,
    X_test: pd.DataFrame,
    y_test: pd.Series,
) -> dict:
    """Run training-only 5-fold CV stats and single read-only test evaluation."""
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    scoring = {
        "accuracy": make_scorer(accuracy_score),
        "macro_precision": make_scorer(
            precision_score, average="macro", zero_division=0
        ),
        "macro_recall": make_scorer(recall_score, average="macro", zero_division=0),
        "macro_f1": make_scorer(f1_score, average="macro", zero_division=0),
        "high_risk_recall": make_scorer(
            recall_score, labels=["high risk"], average="macro", zero_division=0
        ),
        "high_risk_f1": make_scorer(
            f1_score, labels=["high risk"], average="macro", zero_division=0
        ),
        "mid_risk_recall": make_scorer(
            recall_score, labels=["mid risk"], average="macro", zero_division=0
        ),
    }

    cv_scores = cross_validate(clone(pipe), X_train, y_train, cv=cv, scoring=scoring, n_jobs=1)

    fitted = clone(pipe)
    fitted.fit(X_train, y_train)
    y_pred = fitted.predict(X_test)
    cm = confusion_matrix(y_test, y_pred, labels=CLASS_LABELS)

    # Save experimental model artifact safely outside production model path
    slug = (
        name.lower()
        .replace(" ", "_")
        .replace("(", "")
        .replace(")", "")
        .replace("=", "_")
        .replace(",", "")
        .replace("/", "_")
    )
    EXPERIMENTAL_MODELS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(fitted, EXPERIMENTAL_MODELS_DIR / f"{slug}.joblib")

    high_tp = int(cm[2, 2])
    high_fn = int(cm[2, 0] + cm[2, 1])
    high_fp = int(cm[0, 2] + cm[1, 2])
    mid_tp = int(cm[1, 1])
    mid_tot = int(cm[1, :].sum())

    return {
        "candidate": name,
        "cv_accuracy_mean": round(float(np.mean(cv_scores["test_accuracy"])), 4),
        "cv_accuracy_std": round(float(np.std(cv_scores["test_accuracy"], ddof=1)), 4),
        "cv_macro_precision_mean": round(
            float(np.mean(cv_scores["test_macro_precision"])), 4
        ),
        "cv_macro_recall_mean": round(
            float(np.mean(cv_scores["test_macro_recall"])), 4
        ),
        "cv_macro_f1_mean": round(float(np.mean(cv_scores["test_macro_f1"])), 4),
        "cv_macro_f1_std": round(float(np.std(cv_scores["test_macro_f1"], ddof=1)), 4),
        "cv_high_recall_mean": round(
            float(np.mean(cv_scores["test_high_risk_recall"])), 4
        ),
        "cv_high_recall_std": round(
            float(np.std(cv_scores["test_high_risk_recall"], ddof=1)), 4
        ),
        "cv_high_f1_mean": round(float(np.mean(cv_scores["test_high_risk_f1"])), 4),
        "cv_mid_recall_mean": round(
            float(np.mean(cv_scores["test_mid_risk_recall"])), 4
        ),
        "cv_high_recall_folds": [
            round(float(v), 4) for v in cv_scores["test_high_risk_recall"]
        ],
        "test_accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "test_macro_precision": round(
            float(precision_score(y_test, y_pred, average="macro", zero_division=0)), 4
        ),
        "test_macro_recall": round(
            float(recall_score(y_test, y_pred, average="macro", zero_division=0)), 4
        ),
        "test_macro_f1": round(
            float(f1_score(y_test, y_pred, average="macro", zero_division=0)), 4
        ),
        "test_high_recall": round(
            float(high_tp / max(1, high_tp + high_fn)), 4
        ),
        "test_high_f1": round(
            float(
                f1_score(
                    y_test, y_pred, labels=["high risk"], average="macro", zero_division=0
                )
            ),
            4,
        ),
        "test_mid_recall": round(float(mid_tp / max(1, mid_tot)), 4),
        "test_high_fn": high_fn,
        "test_high_fp": high_fp,
        "test_confusion_matrix": str(cm.tolist()),
    }


def run_alternative_experiments(
    X_train: pd.DataFrame,
    y_train: pd.Series,
    X_test: pd.DataFrame,
    y_test: pd.Series,
) -> tuple[pd.DataFrame, Pipeline]:
    """Compare existing RF cleanly against balanced, balanced_subsample, CV-tuned RF & LR."""
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)

    # 1. Existing RF
    existing_rf = Pipeline(
        steps=[
            ("preprocessor", build_risk_preprocessor(scale_numeric=False)),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=120,
                    max_depth=5,
                    min_samples_leaf=1,
                    class_weight="balanced",
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                ),
            ),
        ]
    )

    # 2. RF with class_weight="balanced" (unconstrained depth, 200 trees)
    rf_bal_200 = Pipeline(
        steps=[
            ("preprocessor", build_risk_preprocessor(scale_numeric=False)),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=200,
                    max_depth=None,
                    min_samples_leaf=1,
                    class_weight="balanced",
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                ),
            ),
        ]
    )

    # 3. RF with class_weight="balanced_subsample"
    rf_bal_sub = Pipeline(
        steps=[
            ("preprocessor", build_risk_preprocessor(scale_numeric=False)),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=200,
                    max_depth=6,
                    min_samples_leaf=1,
                    class_weight="balanced_subsample",
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                ),
            ),
        ]
    )

    # 4. Training-only CV tuned RF exploring depth, min_samples_leaf, max_features & custom class weighting
    tune_base = Pipeline(
        steps=[
            ("preprocessor", build_risk_preprocessor(scale_numeric=False)),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=120, random_state=RANDOM_STATE, n_jobs=1
                ),
            ),
        ]
    )
    param_grid = {
        "classifier__max_depth": [5, 7, None],
        "classifier__min_samples_leaf": [1, 2],
        "classifier__max_features": ["sqrt"],
        "classifier__class_weight": [
            "balanced",
            "balanced_subsample",
            {"low risk": 1.0, "mid risk": 2.0, "high risk": 2.5},
        ],
    }
    macro_f1_scorer = make_scorer(f1_score, average="macro", zero_division=0)
    search = GridSearchCV(
        estimator=tune_base,
        param_grid=param_grid,
        cv=cv,
        scoring=macro_f1_scorer,
        n_jobs=1,
        refit=True,
    )
    search.fit(X_train, y_train)
    rf_tuned = search.best_estimator_

    # 5. Balanced Logistic Regression baseline
    lr_bal = Pipeline(
        steps=[
            ("preprocessor", build_risk_preprocessor(scale_numeric=True)),
            (
                "classifier",
                LogisticRegression(
                    C=10.0,
                    class_weight="balanced",
                    max_iter=1500,
                    random_state=RANDOM_STATE,
                ),
            ),
        ]
    )

    candidates = [
        ("Existing RF (depth=5, balanced)", existing_rf),
        ("RF class_weight=balanced (full depth, 200 trees)", rf_bal_200),
        ("RF class_weight=balanced_subsample (depth=6, 200 trees)", rf_bal_sub),
        (
            f"CV-Tuned RF ({search.best_params_['classifier__class_weight']}, depth={search.best_params_['classifier__max_depth']}, leaf={search.best_params_['classifier__min_samples_leaf']})",
            rf_tuned,
        ),
        ("Logistic Regression (class_weight=balanced)", lr_bal),
    ]

    rows = [
        _score_candidate(label, pipe, X_train, y_train, X_test, y_test)
        for label, pipe in candidates
    ]
    df_comp = pd.DataFrame(rows)
    df_comp.to_csv(REPORTS_DIR / "risk_model_experiment_comparison.csv", index=False)
    return df_comp, rf_tuned


def run_calibration_and_thresholds(
    X_train: pd.DataFrame,
    y_train: pd.Series,
    X_test: pd.DataFrame,
    y_test: pd.Series,
) -> dict:
    """Evaluate probability calibration & binary screening thresholds strictly on training CV first."""
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)

    base_rf = Pipeline(
        steps=[
            ("preprocessor", build_risk_preprocessor(scale_numeric=False)),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=120,
                    max_depth=5,
                    min_samples_leaf=1,
                    class_weight="balanced",
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                ),
            ),
        ]
    )

    sigmoid_rf = CalibratedClassifierCV(estimator=clone(base_rf), method="sigmoid", cv=5)
    isotonic_rf = CalibratedClassifierCV(estimator=clone(base_rf), method="isotonic", cv=5)

    cal_models = {
        "Uncalibrated RF": base_rf,
        "Sigmoid (Platt) Calibrated RF": sigmoid_rf,
        "Isotonic Calibrated RF": isotonic_rf,
    }

    # Out-of-fold training CV Brier scores
    cal_results: dict[str, dict] = {}
    oof_probs_by_model: dict[str, tuple[np.ndarray, list[str]]] = {}

    fig, ax = plt.subplots(figsize=(7.2, 5.4), dpi=160)
    ax.plot([0, 1], [0, 1], "k--", alpha=0.5, label="Perfect calibration")

    for label, pipe in cal_models.items():
        oof_probs = cross_val_predict(
            clone(pipe), X_train, y_train, cv=cv, method="predict_proba", n_jobs=1
        )
        fitted = clone(pipe).fit(X_train, y_train)
        classes = list(fitted.classes_)
        oof_probs_by_model[label] = (oof_probs, classes)

        brier_per_cls = {}
        for cls in CLASS_LABELS:
            idx = classes.index(cls)
            y_bin = (y_train == cls).astype(int)
            brier_per_cls[cls] = round(
                float(brier_score_loss(y_bin, oof_probs[:, idx])), 4
            )
        macro_brier = round(float(np.mean(list(brier_per_cls.values()))), 4)

        # Save experimental calibrated artifacts
        if label != "Uncalibrated RF":
            slug = "rf_sigmoid_calibrated" if "Sigmoid" in label else "rf_isotonic_calibrated"
            joblib.dump(fitted, EXPERIMENTAL_MODELS_DIR / f"{slug}.joblib")

        # Held-out observational test Brier (read-only)
        test_probs = fitted.predict_proba(X_test)
        test_brier_high = round(
            float(
                brier_score_loss(
                    (y_test == "high risk").astype(int),
                    test_probs[:, classes.index("high risk")],
                )
            ),
            4,
        )

        cal_results[label] = {
            "oof_train_brier_by_class": brier_per_cls,
            "oof_train_macro_brier": macro_brier,
            "test_high_risk_brier_readonly": test_brier_high,
        }

        high_idx = classes.index("high risk")
        prob_true, prob_pred = calibration_curve(
            (y_train == "high risk").astype(int),
            oof_probs[:, high_idx],
            n_bins=6,
            strategy="quantile",
        )
        ax.plot(
            prob_pred,
            prob_true,
            marker="o",
            linewidth=1.8,
            label=f"{label} (High-Risk Brier={brier_per_cls['high risk']:.3f})",
        )

    ax.set_xlabel("Mean Predicted Probability — high risk (Train 5-Fold OOF)")
    ax.set_ylabel("Observed Fraction of high risk Cases")
    ax.set_title("Model 2 Probability Calibration Reliability (high risk OvR)")
    ax.legend(frameon=False, fontsize=8.5, loc="upper left")
    ax.grid(alpha=0.25, linestyle="--")
    fig.tight_layout()
    fig.savefig(PLOTS_DIR / "risk_probability_calibration.png", dpi=160)
    plt.close(fig)

    # Task 5: Binary High-Risk Screening Threshold sweep strictly on Training OOF P(high risk)
    uncal_oof, uncal_classes = oof_probs_by_model["Uncalibrated RF"]
    p_high_train_oof = uncal_oof[:, uncal_classes.index("high risk")]
    y_train_bin = (y_train == "high risk").astype(int).values
    n_pos_train = int(y_train_bin.sum())
    n_neg_train = int(len(y_train_bin) - n_pos_train)

    thresholds = [0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.55]
    threshold_rows: list[dict] = []

    for thr in thresholds:
        flagged = (p_high_train_oof >= thr).astype(int)
        tp = int(((flagged == 1) & (y_train_bin == 1)).sum())
        fp = int(((flagged == 1) & (y_train_bin == 0)).sum())
        fn = int(((flagged == 0) & (y_train_bin == 1)).sum())
        rec = round(tp / max(1, n_pos_train), 4)
        fpr = round(fp / max(1, n_neg_train), 4)
        prec = round(tp / max(1, tp + fp), 4)
        threshold_rows.append(
            {
                "threshold": thr,
                "train_oof_recall": rec,
                "train_oof_fpr": fpr,
                "train_oof_precision": prec,
                "train_oof_flagged_count": int(flagged.sum()),
                "train_oof_flagged_pct": round(100.0 * flagged.sum() / len(y_train_bin), 1),
                "train_oof_tp": tp,
                "train_oof_fp": fp,
                "train_oof_fn": fn,
            }
        )

    # Plot threshold trade-off
    fig2, ax2 = plt.subplots(figsize=(8.0, 4.8), dpi=160)
    thrs = [r["threshold"] for r in threshold_rows]
    ax2.plot(thrs, [r["train_oof_recall"] for r in threshold_rows], marker="o", label="High-Risk Recall (Sensitivity)", color="#B85D6E", linewidth=2)
    ax2.plot(thrs, [r["train_oof_precision"] for r in threshold_rows], marker="s", label="Precision", color="#49383D", linewidth=2)
    ax2.plot(thrs, [r["train_oof_fpr"] for r in threshold_rows], marker="^", label="False-Positive Rate", color="#D98A4E", linewidth=2)
    ax2.set_xlabel("Experimental Binary Screening Threshold on P(high risk)")
    ax2.set_ylabel("Rate (0.0 – 1.0)")
    ax2.set_ylim(-0.02, 1.05)
    ax2.set_title("Training OOF Trade-Off: High-Risk Recall vs Precision vs FPR")
    ax2.legend(frameon=False, fontsize=9)
    ax2.grid(alpha=0.25, linestyle="--")
    fig2.tight_layout()
    fig2.savefig(PLOTS_DIR / "risk_screening_threshold_tradeoff.png", dpi=160)
    plt.close(fig2)

    # Check observational held-out test metrics at candidate threshold 0.30 (selected purely from Train OOF >= 90% sensitivity)
    existing_model = joblib.load(MODELS_DIR / "maternal_risk_level_model.joblib")
    ex_classes = list(existing_model.classes_)
    p_high_test = existing_model.predict_proba(X_test)[:, ex_classes.index("high risk")]
    y_test_bin = (y_test == "high risk").astype(int).values
    test_thr_metrics = {}
    for thr in [0.25, 0.30, 0.35, 0.50]:
        f_test = (p_high_test >= thr).astype(int)
        tp = int(((f_test == 1) & (y_test_bin == 1)).sum())
        fp = int(((f_test == 1) & (y_test_bin == 0)).sum())
        fn = int(((f_test == 0) & (y_test_bin == 1)).sum())
        test_thr_metrics[str(thr)] = {
            "recall": round(tp / max(1, int(y_test_bin.sum())), 4),
            "fpr": round(fp / max(1, int((1 - y_test_bin).sum())), 4),
            "precision": round(tp / max(1, tp + fp), 4),
            "flagged_count": int(f_test.sum()),
            "tp": tp,
            "fp": fp,
            "fn": fn,
        }

    return {
        "calibration_brier_comparison": cal_results,
        "training_oof_threshold_sweep": threshold_rows,
        "test_readonly_threshold_check": test_thr_metrics,
    }


def main() -> dict:
    df = pd.read_csv(DATASETS_PROCESSED_DIR / "risk_provisional_clean.csv")
    X = df[RISK_FEATURES].copy()
    y = df[RISK_TARGET].copy()

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=RANDOM_STATE, stratify=y
    )

    existing_model = joblib.load(MODELS_DIR / "maternal_risk_level_model.joblib")

    df_fold4, df_mid, diag = analyze_fold4_and_midrisk(
        X_train, y_train, X_test, y_test, existing_model
    )
    df_comp, _ = run_alternative_experiments(X_train, y_train, X_test, y_test)
    cal_thresh = run_calibration_and_thresholds(X_train, y_train, X_test, y_test)

    summary = {
        "fold4_high_risk_total": int(len(df_fold4)),
        "fold4_missed_count": int(df_fold4["is_missed_high_risk"].sum()),
        "mid_risk_test_total": int(len(df_mid)),
        "mid_risk_test_predicted_low": int(df_mid["misclassified_as_low"].sum()),
        "mid_to_low_by_cv_fold": diag["mid_to_low_by_fold"],
        "train_class_medians": diag["train_class_medians"],
        "experiment_comparison": df_comp.to_dict(orient="records"),
        **cal_thresh,
    }
    save_json(summary, REPORTS_DIR / "risk_robustness_summary.json")
    return summary


if __name__ == "__main__":
    res = main()
    print("FOLD 4:", res["fold4_missed_count"], "/", res["fold4_high_risk_total"], "missed")
    print("MID->LOW BY FOLD:", res["mid_to_low_by_cv_fold"])
    print("EXPERIMENTS:")
    for row in res["experiment_comparison"]:
        print(
            f"  {row['candidate']}: CV[acc={row['cv_accuracy_mean']}+-{row['cv_accuracy_std']}, "
            f"mf1={row['cv_macro_f1_mean']}+-{row['cv_macro_f1_std']}, "
            f"hrec={row['cv_high_recall_mean']}+-{row['cv_high_recall_std']}, "
            f"midrec={row['cv_mid_recall_mean']}] | "
            f"TEST[acc={row['test_accuracy']}, mf1={row['test_macro_f1']}, hrec={row['test_high_recall']}, midrec={row['test_mid_recall']}]"
        )
    print("CALIBRATION OOF BRIER:", res["calibration_brier_comparison"])
    print("THRESHOLDS OOF:")
    for t in res["training_oof_threshold_sweep"]:
        print(f"  t={t['threshold']}: rec={t['train_oof_recall']} fpr={t['train_oof_fpr']} prec={t['train_oof_precision']} flagged={t['train_oof_flagged_count']}/304")
