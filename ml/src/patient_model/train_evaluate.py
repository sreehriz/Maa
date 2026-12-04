"""Training, CV tuning, evaluation, visualization, and export for Model 1 (Patient High-Risk)."""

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
    PATIENT_FEATURES,
    PATIENT_TARGET,
    run_patient_cleaning,
)
from ml.src.patient_model.pipeline import build_patient_model_pipelines

RANDOM_STATE = 42
CLASS_LABELS = ["No", "Yes"]


def train_and_evaluate_patient_models() -> dict:
    ensure_output_dirs()
    run_patient_cleaning()

    df = pd.read_csv(DATASETS_PROCESSED_DIR / "patient_model_ready.csv")
    # Explicitly exclude patient_id identifier from predictors
    X = df[PATIENT_FEATURES].copy()
    y = df[PATIENT_TARGET].copy()

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=RANDOM_STATE, stratify=y
    )

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    yes_f1_scorer = make_scorer(f1_score, pos_label="Yes")

    candidates = build_patient_model_pipelines(random_state=RANDOM_STATE)
    fitted_models = {}
    results = {}
    conf_matrices = {}
    feature_importance_panels: dict[str, list[float]] = {}

    for name, (pipe, param_grid) in candidates.items():
        # Tune strictly inside training split; never touch test set
        search = GridSearchCV(
            estimator=pipe,
            param_grid=param_grid,
            cv=cv,
            scoring=yes_f1_scorer,
            n_jobs=1,
            refit=True,
        )
        search.fit(X_train, y_train)
        best_pipe = search.best_estimator_
        fitted_models[name] = best_pipe

        y_pred = best_pipe.predict(X_test)
        classes = list(best_pipe.classes_)
        yes_idx = classes.index("Yes")
        y_prob_yes = best_pipe.predict_proba(X_test)[:, yes_idx]
        y_test_bin = (y_test == "Yes").astype(int)

        cm = confusion_matrix(y_test, y_pred, labels=CLASS_LABELS)
        conf_matrices[name] = cm
        tn, fp, fn, tp = (int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1]))

        report_dict = classification_report(
            y_test, y_pred, labels=CLASS_LABELS, output_dict=True, zero_division=0
        )

        # Held-out permutation importance for consistent model-agnostic interpretability
        perm = permutation_importance(
            best_pipe,
            X_test,
            y_test,
            n_repeats=20,
            random_state=RANDOM_STATE,
            scoring=yes_f1_scorer,
            n_jobs=1,
        )

        clf = best_pipe.named_steps["classifier"]
        if hasattr(clf, "coef_"):
            native_imp = clf.coef_[0].tolist()
            feature_importance_panels["Logistic Regression (Scaled Coef)"] = native_imp
        elif hasattr(clf, "feature_importances_"):
            native_imp = clf.feature_importances_.tolist()
            feature_importance_panels[f"{name} (Impurity)"] = native_imp
        else:
            native_imp = perm.importances_mean.tolist()

        results[name] = {
            "best_params": search.best_params_,
            "cv_mean_yes_f1": round(float(search.best_score_), 4),
            "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
            "precision_yes": round(
                float(precision_score(y_test, y_pred, pos_label="Yes", zero_division=0)),
                4,
            ),
            "recall_yes": round(
                float(recall_score(y_test, y_pred, pos_label="Yes", zero_division=0)), 4
            ),
            "f1_yes": round(
                float(f1_score(y_test, y_pred, pos_label="Yes", zero_division=0)), 4
            ),
            "precision_no": round(
                float(precision_score(y_test, y_pred, pos_label="No", zero_division=0)),
                4,
            ),
            "recall_no": round(
                float(recall_score(y_test, y_pred, pos_label="No", zero_division=0)), 4
            ),
            "f1_no": round(
                float(f1_score(y_test, y_pred, pos_label="No", zero_division=0)), 4
            ),
            "macro_f1": round(
                float(f1_score(y_test, y_pred, average="macro", zero_division=0)), 4
            ),
            "weighted_f1": round(
                float(f1_score(y_test, y_pred, average="weighted", zero_division=0)), 4
            ),
            "roc_auc": round(float(roc_auc_score(y_test_bin, y_prob_yes)), 4),
            "confusion_matrix": {
                "labels": CLASS_LABELS,
                "matrix": cm.tolist(),
                "tn": tn,
                "fp": fp,
                "fn": fn,
                "tp": tp,
            },
            "classification_report": report_dict,
            "native_feature_importance": {
                feat: round(float(val), 4)
                for feat, val in zip(PATIENT_FEATURES, native_imp)
            },
            "permutation_importance_mean": {
                feat: round(float(val), 4)
                for feat, val in zip(PATIENT_FEATURES, perm.importances_mean)
            },
        }

    # Select best model prioritizing Yes-class Recall, then Yes-class F1, then ROC-AUC
    best_model_name = max(
        results.keys(),
        key=lambda m: (
            results[m]["recall_yes"],
            results[m]["f1_yes"],
            results[m]["roc_auc"],
        ),
    )

    # Save plots
    plot_class_distribution(
        counts_by_split={
            "Full Dataset (609)": y.value_counts().to_dict(),
            "Train Split (487)": y_train.value_counts().to_dict(),
            "Test Split (122)": y_test.value_counts().to_dict(),
        },
        class_order=CLASS_LABELS,
        title="Model 1 (Patient High-Risk) — Target Class Distribution",
        out_path=PLOTS_DIR / "patient_class_distribution.png",
    )

    plot_confusion_matrices(
        matrices=conf_matrices,
        class_labels=CLASS_LABELS,
        title="Model 1 (Patient High-Risk) — Test Confusion Matrices (n=122)",
        out_path=PLOTS_DIR / "patient_confusion_matrices.png",
    )

    model_order = list(results.keys())
    plot_model_comparison(
        model_names=model_order,
        metric_rows={
            "Accuracy": [results[m]["accuracy"] for m in model_order],
            "Precision (Yes)": [results[m]["precision_yes"] for m in model_order],
            "Recall (Yes)": [results[m]["recall_yes"] for m in model_order],
            "F1-score (Yes)": [results[m]["f1_yes"] for m in model_order],
            "ROC-AUC": [results[m]["roc_auc"] for m in model_order],
        },
        title="Model 1 (Patient High-Risk) — Test Performance Comparison",
        out_path=PLOTS_DIR / "patient_model_comparison.png",
    )

    plot_feature_importance(
        feature_names=PATIENT_FEATURES,
        scores_by_model=feature_importance_panels,
        title="Model 1 (Patient High-Risk) — Feature Influence (Non-Causal)",
        out_path=PLOTS_DIR / "patient_feature_importance.png",
    )

    # Export best full fitted preprocessing + classifier pipeline
    best_pipeline = fitted_models[best_model_name]
    model_path = MODELS_DIR / "patient_high_risk_model.joblib"
    joblib.dump(best_pipeline, model_path)

    raw_dataset_path = DATASETS_RAW_DIR / "maternal_dataset.csv"
    metadata = {
        "model_name": "patient_high_risk_model",
        "selected_algorithm": best_model_name,
        "selection_criterion": "Prioritizes high_risk='Yes' Recall, followed by Yes F1-score and ROC-AUC (avoiding accuracy-only bias).",
        "training_date_utc": datetime.now(timezone.utc).isoformat(),
        "dataset_file": "maternal_dataset.csv",
        "dataset_sha256": compute_sha256(raw_dataset_path),
        "total_rows": int(len(df)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "random_state": RANDOM_STATE,
        "feature_names": PATIENT_FEATURES,
        "excluded_features": [
            "patient_id",
            "delivery_mode",
            "baby_condition",
            "baby_sex",
            "birth_weight_grams",
            "apgar_score",
            "admission_reason",
        ],
        "target_column": PATIENT_TARGET,
        "target_classes": list(best_pipeline.classes_),
        "preprocessing": "ColumnTransformer(SimpleImputer(median) + StandardScaler for LR / SimpleImputer(median) for Tree models)",
        "test_metrics_selected_model": results[best_model_name],
        "all_candidate_results": results,
        "clinical_safety_notice": (
            "Experimental ML screening result — requires review by a qualified healthcare professional. "
            "Not a diagnostic tool."
        ),
    }

    save_json(metadata, MODELS_DIR / "patient_high_risk_metadata.json")
    save_json(metadata, REPORTS_DIR / "patient_evaluation_metrics.json")
    return metadata


if __name__ == "__main__":
    summary = train_and_evaluate_patient_models()
    print("BEST PATIENT MODEL:", summary["selected_algorithm"])
    for name, res in summary["all_candidate_results"].items():
        print(
            f"  {name}: acc={res['accuracy']} prec_yes={res['precision_yes']} "
            f"rec_yes={res['recall_yes']} f1_yes={res['f1_yes']} auc={res['roc_auc']} fn={res['confusion_matrix']['fn']}"
        )
