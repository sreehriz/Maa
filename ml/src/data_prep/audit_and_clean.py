"""Reproducible data inspection, audit logging, and cleaning for both datasets."""

from __future__ import annotations

import pandas as pd

from ml.src.common.io_utils import (
    DATASETS_PROCESSED_DIR,
    DATASETS_RAW_DIR,
    compute_sha256,
    ensure_output_dirs,
    save_json,
)

PATIENT_FEATURES = [
    "mother_age_years",
    "parity",
    "gravida",
    "anc_visits",
    "gestational_age_weeks",
]
PATIENT_TARGET = "high_risk"

RISK_FEATURES = [
    "Age",
    "SystolicBP",
    "DiastolicBP",
    "BS",
    "BodyTemp",
    "HeartRate",
]
RISK_TARGET = "RiskLevel"


def _strip_text_columns(df: pd.DataFrame) -> pd.DataFrame:
    cleaned = df.copy()
    for col in cleaned.select_dtypes(include=["object", "string"]).columns:
        cleaned[col] = cleaned[col].apply(
            lambda val: val.strip() if isinstance(val, str) else val
        )
    return cleaned


def run_patient_cleaning() -> dict:
    """Clean patient dataset while preserving missing delivery outcomes untouched."""
    raw_path = DATASETS_RAW_DIR / "maternal_dataset.csv"
    df_raw = pd.read_csv(raw_path)
    df_clean = _strip_text_columns(df_raw)

    # Flag potential consistency anomalies for source review without changing source values
    flags: list[str] = []
    for _, row in df_clean.iterrows():
        row_flags = []
        if row["parity"] > row["gravida"]:
            row_flags.append("parity>gravida")
        if row["gravida"] == 0:
            row_flags.append("gravida==0")
        if row["gestational_age_weeks"] < 28:
            row_flags.append("gestational_age<28w")
        flags.append(";".join(row_flags) if row_flags else "ok")

    df_preserved = df_clean.copy()
    df_preserved["review_flag"] = flags
    df_preserved.to_csv(
        DATASETS_PROCESSED_DIR / "patient_cleaned_preserved.csv", index=False
    )

    # Model-ready antepartum candidate excludes post-delivery outcomes & admission_reason
    model_cols = ["patient_id", *PATIENT_FEATURES, PATIENT_TARGET]
    df_model = df_clean[model_cols].copy()
    df_model.to_csv(DATASETS_PROCESSED_DIR / "patient_model_ready.csv", index=False)

    audit = {
        "dataset": "maternal_dataset.csv",
        "sha256": compute_sha256(raw_path),
        "raw_rows": int(len(df_raw)),
        "raw_columns": list(df_raw.columns),
        "exact_duplicate_rows": int(df_clean.duplicated().sum()),
        "unique_patient_ids": int(df_clean["patient_id"].nunique()),
        "target_counts": df_clean[PATIENT_TARGET].value_counts().to_dict(),
        "missing_values": {
            k: int(v) for k, v in df_clean.isna().sum().items() if int(v) > 0
        },
        "flagged_anomalies": {
            "parity_gt_gravida": int((df_clean["parity"] > df_clean["gravida"]).sum()),
            "gravida_eq_0": int((df_clean["gravida"] == 0).sum()),
            "gestational_age_lt_28": int(
                (df_clean["gestational_age_weeks"] < 28).sum()
            ),
        },
        "excluded_leakage_columns": [
            "delivery_mode",
            "baby_condition",
            "baby_sex",
            "birth_weight_grams",
            "apgar_score",
            "admission_reason",
        ],
        "identifier_excluded_from_features": "patient_id",
        "model_features": PATIENT_FEATURES,
        "model_ready_rows": int(len(df_model)),
    }
    save_json(audit, DATASETS_PROCESSED_DIR / "patient_audit_log.json")
    return audit


def run_risk_cleaning() -> dict:
    """Inspect, deduplicate, and separate ambiguous/anomalous rows in Risk dataset."""
    raw_path = DATASETS_RAW_DIR / "Maternal Health Risk Data Set.csv"
    df_raw = pd.read_csv(raw_path)
    df_clean = _strip_text_columns(df_raw)

    raw_hr7 = int((df_clean["HeartRate"] == 7).sum())
    exact_dups = int(df_clean.duplicated().sum())
    df_dedup = df_clean.drop_duplicates().reset_index(drop=True)
    df_dedup.to_csv(DATASETS_PROCESSED_DIR / "risk_exact_dedup.csv", index=False)

    # Identify conflicting measurement tuples having >1 distinct RiskLevel label
    grouped = (
        df_dedup.groupby(RISK_FEATURES, dropna=False)[RISK_TARGET]
        .agg(["nunique", "count", lambda s: " | ".join(sorted(set(s)))])
        .reset_index()
        .rename(
            columns={
                "nunique": "distinct_label_count",
                "count": "rows",
                "<lambda_0>": "labels",
            }
        )
    )
    conflicting_groups = grouped[grouped["distinct_label_count"] > 1].copy()
    conflicting_groups.to_csv(
        DATASETS_PROCESSED_DIR / "risk_conflicting_labels_excluded.csv", index=False
    )

    conflict_keys = set(
        conflicting_groups[RISK_FEATURES].itertuples(index=False, name=None)
    )
    row_keys = list(df_dedup[RISK_FEATURES].itertuples(index=False, name=None))
    is_conflict = pd.Series([k in conflict_keys for k in row_keys], index=df_dedup.index)
    is_hr7 = df_dedup["HeartRate"] == 7

    df_provisional = df_dedup[~is_conflict & ~is_hr7].reset_index(drop=True)
    df_provisional.to_csv(
        DATASETS_PROCESSED_DIR / "risk_provisional_clean.csv", index=False
    )

    audit = {
        "dataset": "Maternal Health Risk Data Set.csv",
        "sha256": compute_sha256(raw_path),
        "raw_rows": int(len(df_raw)),
        "raw_columns": list(df_raw.columns),
        "missing_values": int(df_clean.isna().sum().sum()),
        "exact_duplicates_removed": exact_dups,
        "dedup_rows": int(len(df_dedup)),
        "raw_target_counts": df_clean[RISK_TARGET].value_counts().to_dict(),
        "dedup_target_counts": df_dedup[RISK_TARGET].value_counts().to_dict(),
        "raw_heart_rate_eq_7": raw_hr7,
        "dedup_heart_rate_eq_7": int(is_hr7.sum()),
        "conflicting_feature_groups": int(len(conflicting_groups)),
        "conflicting_rows_excluded": int(is_conflict.sum()),
        "provisional_clean_rows": int(len(df_provisional)),
        "provisional_target_counts": df_provisional[RISK_TARGET]
        .value_counts()
        .to_dict(),
        "model_features": RISK_FEATURES,
        "limitation_note": (
            "No patient_id exists in source CSV; removing 562 exact duplicate rows prevents "
            "train/test leakage across identical tuples, and excluding 71 conflicting rows + "
            "1 HeartRate=7 anomaly prevents ambiguous/corrupt supervision, though repeated "
            "different visits from the same individual cannot be grouped without IDs."
        ),
    }
    save_json(audit, DATASETS_PROCESSED_DIR / "risk_audit_log.json")
    return audit


def run_all_cleaning() -> tuple[dict, dict]:
    ensure_output_dirs()
    return run_patient_cleaning(), run_risk_cleaning()


if __name__ == "__main__":
    p_audit, r_audit = run_all_cleaning()
    print("PATIENT AUDIT:", p_audit)
    print("RISK AUDIT:", r_audit)
