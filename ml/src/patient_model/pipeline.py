"""Scikit-learn preprocessing + classifier pipelines for Patient High-Risk Prediction."""

from __future__ import annotations

from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

from ml.src.data_prep.audit_and_clean import PATIENT_FEATURES


def build_patient_preprocessor(*, scale_numeric: bool) -> ColumnTransformer:
    """Build reproducible preprocessing transformer strictly for antepartum predictors."""
    steps: list[tuple[str, object]] = [("imputer", SimpleImputer(strategy="median"))]
    if scale_numeric:
        steps.append(("scaler", StandardScaler()))

    numeric_pipeline = Pipeline(steps=steps)
    return ColumnTransformer(
        transformers=[("num", numeric_pipeline, list(PATIENT_FEATURES))],
        remainder="drop",
    )


def build_patient_model_pipelines(random_state: int = 42) -> dict[str, tuple[Pipeline, dict]]:
    """Return candidate pipelines and training-only CV hyperparameter grids."""
    lr_pipe = Pipeline(
        steps=[
            ("preprocessor", build_patient_preprocessor(scale_numeric=True)),
            (
                "classifier",
                LogisticRegression(random_state=random_state, max_iter=1000),
            ),
        ]
    )
    lr_grid = {
        "classifier__C": [0.1, 1.0, 5.0],
        "classifier__class_weight": [None, "balanced"],
    }

    dt_pipe = Pipeline(
        steps=[
            ("preprocessor", build_patient_preprocessor(scale_numeric=False)),
            ("classifier", DecisionTreeClassifier(random_state=random_state)),
        ]
    )
    dt_grid = {
        "classifier__max_depth": [3, 5, 8, None],
        "classifier__min_samples_leaf": [2, 5, 10],
        "classifier__class_weight": [None, "balanced"],
    }

    rf_pipe = Pipeline(
        steps=[
            ("preprocessor", build_patient_preprocessor(scale_numeric=False)),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=200, random_state=random_state, n_jobs=1
                ),
            ),
        ]
    )
    rf_grid = {
        "classifier__max_depth": [4, 6, 10, None],
        "classifier__min_samples_leaf": [1, 3, 5],
        "classifier__class_weight": [None, "balanced"],
    }

    return {
        "Logistic Regression": (lr_pipe, lr_grid),
        "Decision Tree": (dt_pipe, dt_grid),
        "Random Forest": (rf_pipe, rf_grid),
    }
