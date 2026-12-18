"""Bridge connecting registered agent tools directly to existing experimental ML services."""

from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Any

from agent.app.data.base_adapter import ApplicationDataAdapter
from agent.app.data.models import PatientRecordDTO
from ml.integration.schemas.common_types import AccessActorContext, PredictionResponse
from ml.integration.services.maternal_risk_service import MaternalRiskService
from ml.integration.services.patient_high_risk_service import PatientHighRiskService

EXPERIMENTAL_ML_NOTICE = (
    "Experimental ML screening output (not clinically validated and not a medical diagnosis). "
    "Always verify recorded vital signs, check clinical warning indicators, and escalate urgent "
    "symptoms per approved obstetric protocol."
)


class _LazyMlServices:
    """Thread-safe lazy loader matching MlServiceRegistry without retraining or modifying models."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._patient_high_risk_service: PatientHighRiskService | None = None
        self._maternal_risk_classification_service: MaternalRiskService | None = None

    @property
    def patient_high_risk_service(self) -> PatientHighRiskService:
        with self._lock:
            if self._patient_high_risk_service is None:
                self._patient_high_risk_service = PatientHighRiskService()
            return self._patient_high_risk_service

    @property
    def maternal_risk_classification_service(self) -> MaternalRiskService:
        with self._lock:
            if self._maternal_risk_classification_service is None:
                self._maternal_risk_classification_service = MaternalRiskService()
            return self._maternal_risk_classification_service


def _parse_iso_utc(raw: str | None) -> datetime | None:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        normalized = cleaned[:-1] + "+00:00" if cleaned.endswith("Z") else cleaned
        parsed = datetime.fromisoformat(normalized)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc)
    except ValueError:
        return None


def _summarize_prediction(resp: PredictionResponse) -> dict[str, Any]:
    missing = list(resp.validation.missing_fields) if resp.validation else []
    errors = list(resp.validation.validation_errors) if resp.validation else []
    return {
        "service_name": resp.service_name,
        "status": resp.status,
        "model_name": resp.model_name,
        "model_version": resp.model_version,
        "predicted_label": resp.predicted_label,
        "class_probabilities": {
            str(k): round(float(v), 4) for k, v in (resp.class_probabilities or {}).items()
        },
        "validation_status": resp.validation_status,
        "experimental_flag": bool(resp.experimental_flag),
        "missing_fields": missing,
        "validation_errors": errors,
        "prediction_timestamp_utc": resp.timestamp_utc,
        "limitations_notice": resp.limitations_notice,
    }


def _collect_contributing_recorded_factors(
    *,
    measurements: dict[str, Any],
    warning_indicators: list[str],
    missing_fields: list[str],
    outdated: bool,
    anc_visits_count: int | None,
) -> list[str]:
    """Summarize strictly observed measurements/gaps without fabricating clinical diagnoses."""
    factors: list[str] = []
    sys_bp = measurements.get("systolic_bp_mmhg")
    dia_bp = measurements.get("diastolic_bp_mmhg")
    if isinstance(sys_bp, (int, float)) and isinstance(dia_bp, (int, float)):
        if sys_bp >= 140 or dia_bp >= 90:
            factors.append(
                f"Recorded elevated blood pressure ({int(sys_bp)}/{int(dia_bp)} mmHg) — verify repeat BP and check pre-eclampsia warning signs."
            )
    bs = measurements.get("blood_sugar_mmol")
    if isinstance(bs, (int, float)) and bs >= 7.8:
        factors.append(f"Recorded elevated blood glucose ({bs} mmol/L).")
    hb = measurements.get("haemoglobin_g_dl")
    if isinstance(hb, (int, float)) and hb < 11.0:
        factors.append(f"Recorded low haemoglobin ({hb} g/dL) relative to antenatal screening threshold.")
    hr = measurements.get("heart_rate_bpm")
    if isinstance(hr, (int, float)) and hr >= 100:
        factors.append(f"Recorded elevated maternal heart rate ({int(hr)} bpm).")
    if isinstance(anc_visits_count, int) and anc_visits_count < 4:
        factors.append(f"Fewer than 4 ANC contacts recorded so far ({anc_visits_count}).")
    for w in warning_indicators:
        factors.append(f"Recorded clinical warning flag: {w.replace('_', ' ')}.")
    if outdated:
        factors.append("Recorded vital measurements are more than 30 days old and need fresh measurement.")
    if missing_fields:
        factors.append(f"Missing inputs prevent complete ML scoring: {', '.join(missing_fields)}.")
    return factors


class AgentMlRiskBridge:
    """Connects agent workflows safely to Model 1 & Model 2 prediction services."""

    def __init__(self, ml_services: Any | None = None, *, stale_days: int = 30) -> None:
        self._services = ml_services or _LazyMlServices()
        self._fallback_services: _LazyMlServices | None = None
        self._stale_days = stale_days

    def _get_service(self, service_key: str) -> Any:
        svc: Any = None
        if hasattr(self._services, "get_service") and callable(self._services.get_service):
            svc = self._services.get_service(service_key)
        elif hasattr(self._services, service_key):
            svc = getattr(self._services, service_key)
        if svc is None:
            if self._fallback_services is None:
                self._fallback_services = _LazyMlServices()
            svc = getattr(self._fallback_services, service_key)
        return svc

    def evaluate_patient_risk(
        self,
        *,
        actor: AccessActorContext,
        adapter: ApplicationDataAdapter,
        patient_id: str,
        supervisor_explicitly_authorized: bool = False,
        now_utc: datetime | None = None,
    ) -> dict[str, Any]:
        """Run Model 1 & Model 2 strictly on authorized, verified recorded data (never invented)."""
        patient, patient_warnings = adapter.get_patient_profile(
            actor=actor,
            patient_id=patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )
        if patient is None:
            raise ValueError(f"Patient '{patient_id}' was not found.")

        _, visits = adapter.list_antenatal_visits(
            actor=actor,
            patient_id=patient.patient_id,
            limit=5,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )
        reminders = adapter.list_reminders(
            actor=actor,
            patient_id=patient.patient_id,
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )

        merged_measurements, measured_at_utc = self._merge_verified_measurements(patient, visits)
        ref_now = now_utc or datetime.now(timezone.utc)
        measured_dt = _parse_iso_utc(measured_at_utc)
        measurements_are_outdated = (
            (ref_now - measured_dt).days > self._stale_days
            if measured_dt is not None
            else bool(
                any(
                    v is not None
                    for k, v in merged_measurements.items()
                    if k != "measured_at_utc"
                )
            )
        )

        # Build Model 1 payload strictly from verified non-None inputs
        m1_payload: dict[str, Any] = {}
        if patient.age_years is not None:
            m1_payload["mother_age_years"] = patient.age_years
        if patient.parity is not None:
            m1_payload["parity"] = patient.parity
        if patient.gravida is not None:
            m1_payload["gravida"] = patient.gravida
        if patient.anc_visits_count is not None:
            m1_payload["anc_visits"] = patient.anc_visits_count
        if patient.gestational_week is not None:
            m1_payload["gestational_age_weeks"] = patient.gestational_week

        # Build Model 2 payload strictly from verified non-None measurements
        m2_payload: dict[str, Any] = {}
        if patient.age_years is not None:
            m2_payload["Age"] = patient.age_years
        if merged_measurements.get("systolic_bp_mmhg") is not None:
            m2_payload["SystolicBP"] = merged_measurements["systolic_bp_mmhg"]
        if merged_measurements.get("diastolic_bp_mmhg") is not None:
            m2_payload["DiastolicBP"] = merged_measurements["diastolic_bp_mmhg"]
        if merged_measurements.get("blood_sugar_mmol") is not None:
            m2_payload["BS"] = merged_measurements["blood_sugar_mmol"]
        if merged_measurements.get("body_temp_f") is not None:
            m2_payload["BodyTemp"] = merged_measurements["body_temp_f"]
        if merged_measurements.get("heart_rate_bpm") is not None:
            m2_payload["HeartRate"] = merged_measurements["heart_rate_bpm"]

        m1_resp = self._get_service("patient_high_risk_service").predict(
            patient_id=patient.patient_id,
            payload=m1_payload,
            actor=actor,
            allow_synthetic_demo=bool(patient.is_synthetic_demo),
        )
        m2_resp = self._get_service("maternal_risk_classification_service").predict(
            patient_id=patient.patient_id,
            payload=m2_payload,
            actor=actor,
            units={
                "Age": "years",
                "SystolicBP": "mmHg",
                "DiastolicBP": "mmHg",
                "BS": "mmol/L",
                "BodyTemp": "F",
                "HeartRate": "bpm",
            },
            allow_synthetic_demo=bool(patient.is_synthetic_demo),
        )

        m1_summary = _summarize_prediction(m1_resp)
        m2_summary = _summarize_prediction(m2_resp)
        combined_missing = list(
            dict.fromkeys(
                list(m1_summary["missing_fields"]) + list(m2_summary["missing_fields"])
            )
        )
        warning_list = list(dict.fromkeys(list(patient.warning_indicators) + list(patient_warnings)))
        pending_reminders = [
            f"{r.title} (due {r.due_date})"
            for r in reminders
            if r.status in ("scheduled", "pending", "overdue")
        ]

        contributing = _collect_contributing_recorded_factors(
            measurements=merged_measurements,
            warning_indicators=warning_list,
            missing_fields=combined_missing,
            outdated=measurements_are_outdated,
            anc_visits_count=patient.anc_visits_count,
        )

        next_steps = self._recommend_asha_steps(
            care_status=patient.care_status,
            m1_label=m1_summary.get("predicted_label"),
            m2_label=m2_summary.get("predicted_label"),
            missing_fields=combined_missing,
            outdated=measurements_are_outdated,
            pending_reminders=pending_reminders,
        )

        return {
            "patient_id": patient.patient_id,
            "patient_name": patient.full_name,
            "village": patient.village,
            "gestational_week": patient.gestational_week,
            "trimester": patient.trimester,
            "care_status": patient.care_status,
            "next_visit": patient.next_visit,
            "recorded_measurements": merged_measurements,
            "measured_at_utc": measured_at_utc,
            "measurements_are_outdated": measurements_are_outdated,
            "data_is_synthetic": bool(patient.is_synthetic_demo or patient.measurements_are_synthetic),
            "recorded_clinical_warnings": warning_list,
            "pending_followup_reminders": pending_reminders,
            "missing_fields": combined_missing,
            "model_1_prediction": m1_summary,
            "model_2_prediction": m2_summary,
            "top_contributing_recorded_factors": contributing,
            "recommended_asha_next_steps": next_steps,
            "prediction_timestamp_utc": m2_summary["prediction_timestamp_utc"]
            or m1_summary["prediction_timestamp_utc"]
            or datetime.now(timezone.utc).isoformat(),
            "experimental_disclaimer": EXPERIMENTAL_ML_NOTICE,
        }

    def evaluate_cohort_risk_overview(
        self,
        *,
        actor: AccessActorContext,
        adapter: ApplicationDataAdapter,
        filter_mode: str = "all",
        query: str | None = None,
        limit: int = 20,
        supervisor_explicitly_authorized: bool = False,
        now_utc: datetime | None = None,
    ) -> dict[str, Any]:
        """Screen authorized assigned cohort separating clinical warnings, ML scores & gaps."""
        assigned = adapter.search_assigned_mothers(
            actor=actor,
            query=query or "",
            supervisor_explicitly_authorized=supervisor_explicitly_authorized,
        )[: min(max(1, limit), 50)]
        rows: list[dict[str, Any]] = []
        high_ml_count = 0
        mid_ml_count = 0
        clinical_warning_count = 0
        incomplete_count = 0
        outdated_count = 0
        eval_timestamp = datetime.now(timezone.utc).isoformat()

        for patient in assigned:
            detail = self.evaluate_patient_risk(
                actor=actor,
                adapter=adapter,
                patient_id=patient.patient_id,
                supervisor_explicitly_authorized=supervisor_explicitly_authorized,
                now_utc=now_utc,
            )
            m1_label = detail["model_1_prediction"].get("predicted_label")
            m2_label = detail["model_2_prediction"].get("predicted_label")
            m1_norm = str(m1_label or "").strip().lower()
            m2_norm = str(m2_label or "").strip().lower()
            has_warning = bool(detail["recorded_clinical_warnings"]) or patient.care_status in (
                "flagged",
                "high-risk",
            )
            has_ml_high = m1_norm in ("high risk", "high_risk", "yes") or m2_norm == "high risk"
            has_ml_mid = m2_norm == "mid risk"
            has_missing = bool(detail["missing_fields"])
            is_outdated = bool(detail["measurements_are_outdated"])

            if has_warning:
                clinical_warning_count += 1
            if has_ml_high:
                high_ml_count += 1
            elif has_ml_mid:
                mid_ml_count += 1
            if has_missing:
                incomplete_count += 1
            if is_outdated:
                outdated_count += 1

            summary_item = {
                "patient_id": detail["patient_id"],
                "patient_name": detail["patient_name"],
                "gestational_week": detail["gestational_week"],
                "care_status": detail["care_status"],
                "next_visit": detail["next_visit"],
                "recorded_clinical_warnings": detail["recorded_clinical_warnings"],
                "model_1_label": m1_label,
                "model_2_label": m2_label,
                "model_2_status": detail["model_2_prediction"].get("status"),
                "missing_fields": detail["missing_fields"],
                "measurements_are_outdated": is_outdated,
                "measured_at_utc": detail["measured_at_utc"],
                "top_contributing_recorded_factors": detail["top_contributing_recorded_factors"],
                "prediction_timestamp_utc": detail["prediction_timestamp_utc"],
                "needs_attention": has_warning or has_ml_high or is_outdated or has_missing,
            }
            if filter_mode == "high_risk" and not (has_ml_high or has_warning):
                continue
            if filter_mode == "flagged" and not has_warning:
                continue
            if filter_mode == "incomplete_or_outdated" and not (has_missing or is_outdated):
                continue
            if filter_mode == "pending_followup" and not (
                has_warning or has_ml_high or detail["pending_followup_reminders"]
            ):
                continue
            rows.append(summary_item)

        # Rank attention-needing cases first cleanly for progressive card display
        rows.sort(
            key=lambda r: (
                0
                if (
                    str(r["model_2_label"] or "").strip().lower() == "high risk"
                    or str(r["model_1_label"] or "").strip().lower() in ("high risk", "high_risk", "yes")
                )
                else 1,
                0 if r["recorded_clinical_warnings"] or r["care_status"] == "flagged" else 1,
                0 if r["measurements_are_outdated"] or r["missing_fields"] else 1,
                r["patient_id"],
            )
        )
        ordered_ids = [str(r["patient_id"]) for r in rows]

        return {
            "total_assigned_evaluated": len(assigned),
            "matched_count": len(rows),
            "clinical_warning_count": clinical_warning_count,
            "ml_high_risk_count": high_ml_count,
            "ml_mid_risk_count": mid_ml_count,
            "incomplete_data_count": incomplete_count,
            "outdated_data_count": outdated_count,
            "ordered_patient_ids": ordered_ids,
            "patients": rows,
            "prediction_timestamp_utc": eval_timestamp,
            "experimental_disclaimer": EXPERIMENTAL_ML_NOTICE,
        }

    @staticmethod
    def _merge_verified_measurements(
        patient: PatientRecordDTO,
        visits: list[Any],
    ) -> tuple[dict[str, Any], str | None]:
        """Combine profile measurements with newest ANC visit vitals without fabricating gaps."""
        meas: dict[str, Any] = {
            "age_years": patient.age_years,
            "parity": patient.parity,
            "gravida": patient.gravida,
            "anc_visits_count": patient.anc_visits_count,
            "gestational_age_weeks": patient.gestational_week,
            "systolic_bp_mmhg": patient.systolic_bp,
            "diastolic_bp_mmhg": patient.diastolic_bp,
            "blood_sugar_mmol": patient.blood_sugar_mmol,
            "body_temp_f": patient.body_temp_f,
            "heart_rate_bpm": patient.heart_rate_bpm,
            "haemoglobin_g_dl": patient.haemoglobin_g_dl,
        }
        measured_at = patient.last_measured_at_utc
        if visits:
            latest = visits[0]
            latest_ts = getattr(latest, "created_at_utc", None) or getattr(latest, "visit_date", None)
            if getattr(latest, "systolic_bp", None) is not None:
                meas["systolic_bp_mmhg"] = latest.systolic_bp
                if latest_ts:
                    measured_at = str(latest_ts)
            if getattr(latest, "diastolic_bp", None) is not None:
                meas["diastolic_bp_mmhg"] = latest.diastolic_bp
            if getattr(latest, "haemoglobin_g_dl", None) is not None:
                meas["haemoglobin_g_dl"] = latest.haemoglobin_g_dl
            if getattr(latest, "weight_kg", None) is not None:
                meas["weight_kg"] = latest.weight_kg
        return {k: v for k, v in meas.items() if v is not None}, measured_at

    @staticmethod
    def _recommend_asha_steps(
        *,
        care_status: str,
        m1_label: str | None,
        m2_label: str | None,
        missing_fields: list[str],
        outdated: bool,
        pending_reminders: list[str],
    ) -> list[str]:
        steps: list[str] = []
        m1_norm = str(m1_label or "").strip().lower()
        m2_norm = str(m2_label or "").strip().lower()
        if m1_norm in ("high risk", "high_risk", "yes") or m2_norm == "high risk" or care_status == "flagged":
            steps.append(
                "Arrange timely ANM/Medical Officer review and screen for danger signs (severe headache, vision changes, swelling, or reduced fetal movements)."
            )
        if missing_fields or outdated:
            steps.append(
                "Record updated vitals (BP, blood glucose, temperature, heart rate) during the next home or sub-centre visit."
            )
        if pending_reminders:
            steps.append(f"Follow up on pending task: {pending_reminders[0]}.")
        if not steps:
            steps.append(
                "Continue routine scheduled ANC follow-up and encourage regular iron/folate adherence."
            )
        return steps
