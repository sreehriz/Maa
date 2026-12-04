"""Training, CV tuning, leakage-safe split, evaluation, and export for Model 2 (Maternal Health Risk)."""

from __future__ import annotations

from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.inspection import permutation_importance
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    make_scorer,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import GridSearchCV, StratifiedKFold, train_test_split

from ml.src.common.io_utils import (
    DATASETS_PROCESSED_DIR,
    DATASETS_RAW_DIR,
    MODELS_DIR,
    PLOTS_DIR,
    REPORTS_DIR,
    compute_sha256,
    ensure_output_dirs,
    save_json,
)
from ml.src.common.plot_utils import (
    plot_class_distribution,
    plot_confusion_matrices,
    plot_feature_importance,
    plot_model_comparison,
)
from ml.src.data_prep.audit_and_clean import (
    RISK_FEATURES,
    RISK_TARGET,
    run_risk_cleaning,
)
from ml.src.risk_model.pipeline import build_risk_model_pipelines

RANDOM_STATE = 42
CLASS_LABELS = ["low risk", "mid risk", "high risk"]


def _evaluate_on_dataset(
    df: pd.DataFrame, *, save_plots_and_artifacts: bool
) -> tuple[dict, dict]:
    X = df[RISK_FEATURES].copy()
    y = df[RISK_TARGET].copy()

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=RANDOM_STATE, stratify=y
    )

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    macro_f1_scorer = make_scorer(f1_score, average="macro")

    candidates = build_risk_model_pipelines(random_state=RANDOM_STATE)
    fitted_models = {}
    results = {}
    conf_matrices = {}
    feature_importance_panels: dict[str, list[float]] = {}

    for name, (pipe, param_grid) in candidates.items():
        search = GridSearchCV(
            estimator=pipe,
            param_grid=param_grid,
            cv=cv,
            scoring=macro_f1_scorer,
            n_jobs=1,
            refit=True,
        )
        search.fit(X_train, y_train)
        best_pipe = search.best_estimator_
        fitted_models[name] = best_pipe

        y_pred = best_pipe.predict(X_test)
        classes = list(best_pipe.classes_)
        probs = best_pipe.predict_proba(X_test)

        cm = confusion_matrix(y_test, y_pred, labels=CLASS_LABELS)
        conf_matrices[name] = cm
        report_dict = classification_report(
            y_test, y_pred, labels=CLASS_LABELS, output_dict=True, zero_division=0
        )

        perm = permutation_importance(
            best_pipe,
            X_test,
            y_test,
            n_repeats=20,
            random_state=RANDOM_STATE,
            scoring=macro_f1_scorer,
            n_jobs=1,
        )

        clf = best_pipe.named_steps["classifier"]
        if hasattr(clf, "coef_"):
            high_idx = classes.index("high risk")
            native_imp = clf.coef_[high_idx].tolist()
            if save_plots_and_artifacts:
                feature_importance_panels[
                    "Logistic Regression (High-Risk Coef)"
                ] = native_imp
        elif hasattr(clf, "feature_importances_"):
            native_imp = clf.feature_importances_.tolist()
            if save_plots_and_artifacts:
                feature_importance_panels[f"{name} (Impurity)"] = native_imp
        else:
            native_imp = perm.importances_mean.tolist()

        high_fn = int(cm[2, 0] + cm[2, 1])  # True high risk predicted as low or mid
        roc_ovr = float(
            roc_auc_score(
                y_test,
                probs,
                labels=classes,
                multi_class="ovr",
                average="macro",
            )
        )

        results[name] = {
            "best_params": search.best_params_,
            "cv_macro_f1": round(float(search.best_score_), 4),
            "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
            "macro_precision": round(
                float(precision_score(y_test, y_pred, average="macro", zero_division=0)),
                4,
            ),
            "macro_recall": round(
                float(recall_score(y_test, y_pred, average="macro", zero_division=0)), 4
            ),
            "macro_f1": round(
                float(f1_score(y_test, y_pred, average="macro", zero_division=0)), 4
            ),
            "weighted_f1": round(
                float(f1_score(y_test, y_pred, average="weighted", zero_division=0)), 4
            ),
            "high_risk_precision": round(
                float(report_dict["high risk"]["precision"]), 4
            ),
            "high_risk_recall": round(float(report_dict["high risk"]["recall"]), 4),
            "high_risk_f1": round(float(report_dict["high risk"]["f1-score"]), 4),
            "mid_risk_f1": round(float(report_dict["mid risk"]["f1-score"]), 4),
            "low_risk_f1": round(float(report_dict["low risk"]["f1-score"]), 4),
            "high_risk_false_negatives": high_fn,
            "roc_auc_ovr_macro": round(roc_ovr, 4),
            "confusion_matrix": {
                "labels": CLASS_LABELS,
                "matrix": cm.tolist(),
            },
            "classification_report": report_dict,
            "native_feature_importance": {
                feat: round(float(val), 4)
                for feat, val in zip(RISK_FEATURES, native_imp)
            },
            "permutation_importance_mean": {
                feat: round(float(val), 4)
                for feat, val in zip(RISK_FEATURES, perm.importances_mean)
            },
        }

    if save_plots_and_artifacts:
        df_raw = pd.read_csv(DATASETS_RAW_DIR / "Maternal Health Risk Data Set.csv")
        df_dedup = pd.read_csv(DATASETS_PROCESSED_DIR / "risk_exact_dedup.csv")
        plot_class_distribution(
            counts_by_split={
                f"Raw CSV ({len(df_raw)})": df_raw[RISK_TARGET].str.strip().value_counts().to_dict(),
                f"Exact Dedup ({len(df_dedup)})": df_dedup[RISK_TARGET].value_counts().to_dict(),
                f"Provisional Clean ({len(df)})": y.value_counts().to_dict(),
            },
            class_order=CLASS_LABELS,
            title="Model 2 (Maternal Risk) — Class Distribution Across Cleaning Stages",
            out_path=PLOTS_DIR / "risk_class_distribution.png",
        )

        plot_confusion_matrices(
            matrices=conf_matrices,
            class_labels=CLASS_LABELS,
            title=f"Model 2 (Maternal Risk) — Test Confusion Matrices (n={len(y_test)})",
            out_path=PLOTS_DIR / "risk_confusion_matrices.png",
        )

        model_order = list(results.keys())
        plot_model_comparison(
            model_names=model_order,
            metric_rows={
                "Accuracy": [results[m]["accuracy"] for m in model_order],
                "Macro Recall": [results[m]["macro_recall"] for m in model_order],
                "Macro F1": [results[m]["macro_f1"] for m in model_order],
                "High-Risk Recall": [
                    results[m]["high_risk_recall"] for m in model_order
                ],
                "High-Risk F1": [results[m]["high_risk_f1"] for m in model_order],
            },
            title="Model 2 (Maternal Risk) — Test Performance Comparison",
            out_path=PLOTS_DIR / "risk_model_comparison.png",
        )

        plot_feature_importance(
            feature_names=RISK_FEATURES,
            scores_by_model=feature_importance_panels,
            title="Model 2 (Maternal Risk) — Feature Influence (Non-Causal)",
            out_path=PLOTS_DIR / "risk_feature_importance.png",
        )

    return results, fitted_models


def train_and_evaluate_risk_models() -> dict:
    ensure_output_dirs()
    audit = run_risk_cleaning()

    df_clean = pd.read_csv(DATASETS_PROCESSED_DIR / "risk_provisional_clean.csv")
    df_dedup = pd.read_csv(DATASETS_PROCESSED_DIR / "risk_exact_dedup.csv")

    primary_results, primary_models = _evaluate_on_dataset(
        df_clean, save_plots_and_artifacts=True
    )
    # Sensitivity run on 452 exact-dedup rows (keeping conflicting-label tuples & HeartRate=7)
    sensitivity_results, _ = _evaluate_on_dataset(
        df_dedup, save_plots_and_artifacts=False
    )

    # Select best model prioritizing High-Risk Recall, then Macro-F1, then OvR ROC-AUC
    best_model_name = max(
        primary_results.keys(),
        key=lambda m: (
            primary_results[m]["high_risk_recall"],
            primary_results[m]["macro_f1"],
            primary_results[m]["roc_auc_ovr_macro"],
        ),
    )

    best_pipeline = primary_models[best_model_name]
    joblib.dump(best_pipeline, MODELS_DIR / "maternal_risk_level_model.joblib")

    raw_dataset_path = DATASETS_RAW_DIR / "Maternal Health Risk Data Set.csv"
    metadata = {
        "model_name": "maternal_risk_level_model",
        "selected_algorithm": best_model_name,
        "selection_criterion": (
            "Prioritizes 'high risk' Recall alongside Macro-F1 and Macro OvR ROC-AUC "
            "to prevent accuracy-only bias on imbalanced maternal risk tiers."
        ),
        "training_date_utc": datetime.now(timezone.utc).isoformat(),
        "dataset_file": "Maternal Health Risk Data Set.csv",
        "dataset_sha256": compute_sha256(raw_dataset_path),
        "cleaning_audit": audit,
        "primary_dataset_rows": int(len(df_clean)),
        "primary_train_rows": int(round(len(df_clean) * 0.8)),
        "primary_test_rows": int(len(df_clean) - round(len(df_clean) * 0.8)),
        "random_state": RANDOM_STATE,
        "feature_names": RISK_FEATURES,
        "target_column": RISK_TARGET,
        "target_classes": list(best_pipeline.classes_),
        "preprocessing": "ColumnTransformer(SimpleImputer(median) + StandardScaler for LR / SimpleImputer(median) for Tree models)",
        "test_metrics_selected_model": primary_results[best_model_name],
        "all_candidate_results": primary_results,
        "sensitivity_analysis_452_dedup_rows": sensitivity_results,
        "clinical_safety_notice": (
            "Experimental ML screening result — requires review by a qualified healthcare professional. "
            "Not a diagnostic tool."
        ),
    }

    save_json(metadata, MODELS_DIR / "maternal_risk_level_metadata.json")
    save_json(metadata, REPORTS_DIR / "risk_evaluation_metrics.json")
    return metadata


if __name__ == "__main__":
    summary = train_and_evaluate_risk_models()
    print("BEST RISK MODEL:", summary["selected_algorithm"])
    for name, res in summary["all_candidate_results"].items():
        print(
            f"  [380 clean] {name}: acc={res['accuracy']} macro_f1={res['macro_f1']} "
            f"high_rec={res['high_risk_recall']} high_f1={res['high_risk_f1']} high_fn={res['high_risk_false_negatives']}"
        )
    print("Sensitivity [452 exact-dedup with conflicts]:")
    for name, res in summary["sensitivity_analysis_452_dedup_rows"].items():
        print(
            f"  [452 dedup] {name}: acc={res['accuracy']} macro_f1={res['macro_f1']} "
            f"high_rec={res['high_risk_recall']} high_f1={res['high_risk_f1']}"
        )
