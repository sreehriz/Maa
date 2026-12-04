"""Independent validation review for Model 2 (Maternal Health Risk Classification).

Does NOT retrain or alter the saved model artifact (`maternal_risk_level_model.joblib`)
or the held-out test split (`risk_evaluation_metrics.json`). Runs leakage checks,
extracts exact confusion matrices & OvR high-risk counts, and computes 5-fold
stratified CV (mean +/- std) strictly within the training split.
"""

from __future__ import annotations

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, make_scorer, recall_score
from sklearn.model_selection import StratifiedKFold, cross_validate, train_test_split

from ml.src.common.io_utils import (
    DATASETS_PROCESSED_DIR,
    MODELS_DIR,
    REPORTS_DIR,
    load_json,
    save_json,
)
from ml.src.data_prep.audit_and_clean import RISK_FEATURES, RISK_TARGET
from ml.src.risk_model.pipeline import build_risk_preprocessor
from ml.src.risk_model.train_evaluate import CLASS_LABELS, RANDOM_STATE

from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.tree import DecisionTreeClassifier


def _build_fixed_candidate(model_name: str, best_params: dict) -> Pipeline:
    """Reconstruct exact pipeline using best_params already chosen on training CV."""
    if model_name == "Logistic Regression":
        clf = LogisticRegression(
            random_state=RANDOM_STATE,
            max_iter=1500,
            C=best_params["classifier__C"],
            class_weight=best_params["classifier__class_weight"],
        )
        return Pipeline([("preprocessor", build_risk_preprocessor(scale_numeric=True)), ("classifier", clf)])

    if model_name == "Decision Tree":
        clf = DecisionTreeClassifier(
            random_state=RANDOM_STATE,
            max_depth=best_params["classifier__max_depth"],
            min_samples_leaf=best_params["classifier__min_samples_leaf"],
            class_weight=best_params["classifier__class_weight"],
        )
        return Pipeline([("preprocessor", build_risk_preprocessor(scale_numeric=False)), ("classifier", clf)])

    if model_name == "Random Forest":
        clf = RandomForestClassifier(
            n_estimators=120,
            random_state=RANDOM_STATE,
            n_jobs=1,
            max_depth=best_params["classifier__max_depth"],
            min_samples_leaf=best_params["classifier__min_samples_leaf"],
            class_weight=best_params["classifier__class_weight"],
        )
        return Pipeline([("preprocessor", build_risk_preprocessor(scale_numeric=False)), ("classifier", clf)])

    raise ValueError(f"Unknown model name: {model_name}")


def run_validation_review() -> dict:
    df = pd.read_csv(DATASETS_PROCESSED_DIR / "risk_provisional_clean.csv")
    eval_metrics = load_json(REPORTS_DIR / "risk_evaluation_metrics.json")
    saved_model = joblib.load(MODELS_DIR / "maternal_risk_level_model.joblib")

    X = df[RISK_FEATURES].copy()
    y = df[RISK_TARGET].copy()

    # Exact reproducible 80/20 stratified split
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=RANDOM_STATE, stratify=y
    )

    # 1. Exact split sample counts (total & per class)
    split_counts = {
        "total_rows": int(len(df)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "train_class_counts": y_train.value_counts().reindex(CLASS_LABELS, fill_value=0).to_dict(),
        "test_class_counts": y_test.value_counts().reindex(CLASS_LABELS, fill_value=0).to_dict(),
    }

    # 2. Leakage & duplicate check across X_train and X_test
    train_feat_tuples = set(X_train.itertuples(index=False, name=None))
    test_feat_tuples = set(X_test.itertuples(index=False, name=None))
    overlapping_features = train_feat_tuples.intersection(test_feat_tuples)

    train_full_tuples = set(pd.concat([X_train, y_train], axis=1).itertuples(index=False, name=None))
    test_full_tuples = set(pd.concat([X_test, y_test], axis=1).itertuples(index=False, name=None))
    overlapping_full = train_full_tuples.intersection(test_full_tuples)

    internal_train_dups = int(X_train.duplicated().sum())
    internal_test_dups = int(X_test.duplicated().sum())

    # Also verify saved_model predictions on X_test match eval_metrics identically (confirming no modification)
    saved_pred = saved_model.predict(X_test)
    saved_cm = confusion_matrix(y_test, saved_pred, labels=CLASS_LABELS).tolist()
    assert saved_cm == eval_metrics["all_candidate_results"]["Random Forest"]["confusion_matrix"]["matrix"], (
        "Saved joblib predictions must match stored evaluation confusion matrix exactly!"
    )

    # 3. High-risk OvR TP / FP / TN / FN from exact saved test confusion matrices
    high_idx = CLASS_LABELS.index("high risk")
    ovr_high_risk_counts = {}
    for model_name, res in eval_metrics["all_candidate_results"].items():
        cm = np.array(res["confusion_matrix"]["matrix"], dtype=int)
        total = int(cm.sum())
        tp = int(cm[high_idx, high_idx])
        fn = int(cm[high_idx, :].sum() - tp)
        fp = int(cm[:, high_idx].sum() - tp)
        tn = int(total - tp - fn - fp)
        ovr_high_risk_counts[model_name] = {
            "confusion_matrix": cm.tolist(),
            "tp_high_risk": tp,
            "fp_high_risk": fp,
            "tn_high_risk": tn,
            "fn_high_risk": fn,
            "test_accuracy": res["accuracy"],
            "test_macro_f1": res["macro_f1"],
            "test_high_risk_recall": res["high_risk_recall"],
            "test_high_risk_f1": res["high_risk_f1"],
        }

    # 4. Stratified 5-fold CV strictly inside X_train, y_train (304 rows)
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    scoring = {
        "accuracy": make_scorer(accuracy_score),
        "macro_f1": make_scorer(f1_score, average="macro", zero_division=0),
        "high_risk_recall": make_scorer(
            recall_score, labels=["high risk"], average="macro", zero_division=0
        ),
        "high_risk_f1": make_scorer(
            f1_score, labels=["high risk"], average="macro", zero_division=0
        ),
    }

    cv_summary = {}
    for model_name, res in eval_metrics["all_candidate_results"].items():
        pipe = _build_fixed_candidate(model_name, res["best_params"])
        scores = cross_validate(
            clone(pipe),
            X_train,
            y_train,
            cv=cv,
            scoring=scoring,
            n_jobs=1,
            return_train_score=False,
        )
        fold_high_rec = [round(float(v), 4) for v in scores["test_high_risk_recall"]]
        cv_summary[model_name] = {
            "best_params": res["best_params"],
            "accuracy_mean": round(float(np.mean(scores["test_accuracy"])), 4),
            "accuracy_std": round(float(np.std(scores["test_accuracy"], ddof=1)), 4),
            "macro_f1_mean": round(float(np.mean(scores["test_macro_f1"])), 4),
            "macro_f1_std": round(float(np.std(scores["test_macro_f1"], ddof=1)), 4),
            "high_risk_recall_mean": round(float(np.mean(scores["test_high_risk_recall"])), 4),
            "high_risk_recall_std": round(float(np.std(scores["test_high_risk_recall"], ddof=1)), 4),
            "high_risk_f1_mean": round(float(np.mean(scores["test_high_risk_f1"])), 4),
            "high_risk_f1_std": round(float(np.std(scores["test_high_risk_f1"], ddof=1)), 4),
            "per_fold": {
                "accuracy": [round(float(v), 4) for v in scores["test_accuracy"]],
                "macro_f1": [round(float(v), 4) for v in scores["test_macro_f1"]],
                "high_risk_recall": fold_high_rec,
                "high_risk_f1": [round(float(v), 4) for v in scores["test_high_risk_f1"]],
            },
            "high_risk_recall_min": round(float(np.min(fold_high_rec)), 4),
            "high_risk_recall_max": round(float(np.max(fold_high_rec)), 4),
        }

    review = {
        "split_counts": split_counts,
        "leakage_checks": {
            "feature_tuple_overlap_train_vs_test": len(overlapping_features),
            "full_row_overlap_train_vs_test": len(overlapping_full),
            "internal_train_feature_duplicates": internal_train_dups,
            "internal_test_feature_duplicates": internal_test_dups,
            "saved_model_matches_recorded_test_cm": True,
        },
        "test_set_ovr_high_risk": ovr_high_risk_counts,
        "training_5fold_stratified_cv": cv_summary,
    }
    save_json(review, REPORTS_DIR / "risk_validation_review.json")
    return review


if __name__ == "__main__":
    out = run_validation_review()
    print("SPLIT COUNTS:", out["split_counts"])
    print("LEAKAGE CHECKS:", out["leakage_checks"])
    print("HIGH-RISK OVR TEST COUNTS:")
    for name, c in out["test_set_ovr_high_risk"].items():
        print(f"  {name}: TP={c['tp_high_risk']} FP={c['fp_high_risk']} TN={c['tn_high_risk']} FN={c['fn_high_risk']} cm={c['confusion_matrix']}")
    print("5-FOLD CV ON X_train (n=304):")
    for name, cvres in out["training_5fold_stratified_cv"].items():
        print(
            f"  {name}: acc={cvres['accuracy_mean']}+-{cvres['accuracy_std']}, "
            f"macro_f1={cvres['macro_f1_mean']}+-{cvres['macro_f1_std']}, "
            f"high_rec={cvres['high_risk_recall_mean']}+-{cvres['high_risk_recall_std']} "
            f"(folds={cvres['per_fold']['high_risk_recall']}), "
            f"high_f1={cvres['high_risk_f1_mean']}+-{cvres['high_risk_f1_std']}"
        )
