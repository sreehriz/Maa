"""Comprehensive unit & integration tests for Phase 5A ML integration architecture."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from ml.integration.offline_cache.local_cache_adapter import OfflinePredictionCache
from ml.integration.safety.clinical_safety_layer import ClinicalSafetyLayer
from ml.integration.schemas.common_types import EXPERIMENTAL_STATUS, AccessActorContext
from ml.integration.services.maternal_risk_service import MaternalRiskService
from ml.integration.services.patient_high_risk_service import PatientHighRiskService


class TestMlIntegrationArchitecture(unittest.TestCase):
    """Verifies strict isolation, unit validation, safety layer, RBAC, and caching."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.patient_service = PatientHighRiskService()
        cls.risk_service = MaternalRiskService()
        cls.asha_actor = AccessActorContext(
            role="ASHA_WORKER",
            actor_id="ASHA004",
            assigned_patient_ids=("P001", "P002"),
        )
        cls.other_asha = AccessActorContext(
            role="ASHA_WORKER",
            actor_id="ASHA001",
            assigned_patient_ids=("P099",),
        )
        cls.mother_actor = AccessActorContext(role="MOTHER", actor_id="P001")
        cls.other_mother = AccessActorContext(role="MOTHER", actor_id="P002")

    def test_service_and_artifact_separation(self) -> None:
        """Model 1 and Model 2 remain completely separated across artifacts and schemas."""
        self.assertNotEqual(
            self.patient_service.service_name, self.risk_service.service_name
        )
        self.assertNotEqual(self.patient_service.model_path, self.risk_service.model_path)
        self.assertNotEqual(
            self.patient_service.metadata_path, self.risk_service.metadata_path
        )
        self.assertEqual(self.patient_service.dataset_source, "maternal_dataset.csv")
        self.assertEqual(
            self.risk_service.dataset_source, "Maternal Health Risk Data Set.csv"
        )
        self.assertNotIn("patient_id", self.patient_service.feature_order)

    def test_valid_predictions_and_structured_response(self) -> None:
        """Both services load saved .joblib pipelines and emit compliant experimental responses."""
        m1_resp = self.patient_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "patient_id": "P001",  # must be ignored as feature
                "mother_age_years": 26,
                "parity": 1,
                "gravida": 2,
                "anc_visits": 4,
                "gestational_age_weeks": 28,
            },
        )
        self.assertEqual(m1_resp.status, "experimental_prediction")
        self.assertIn(m1_resp.predicted_label, ("Yes", "No"))
        self.assertEqual(m1_resp.validation_status, EXPERIMENTAL_STATUS)
        self.assertTrue(m1_resp.experimental_flag)
        self.assertEqual(m1_resp.sync_status, "local-only")
        self.assertIsNotNone(m1_resp.safety)
        assert m1_resp.safety is not None
        self.assertFalse(m1_resp.safety.declares_patient_safe)
        self.assertTrue(m1_resp.safety.requires_clinician_review)
        self.assertIsNone(m1_resp.safety.diagnosis)
        self.assertIsNone(m1_resp.safety.treatment_recommendation)
        self.assertNotIn("patient_id", m1_resp.validation.normalized_features)  # type: ignore[union-attr]

        m2_resp = self.risk_service.predict(
            patient_id="P001",
            actor=self.mother_actor,
            payload={
                "Age": {"value": 25, "unit": "years"},
                "SystolicBP": {"value": 110, "unit": "mmHg"},
                "DiastolicBP": {"value": 70, "unit": "mmHg"},
                "BS": {"value": 6.5, "unit": "mmol/L"},
                "BodyTemp": {"value": 98.4, "unit": "F"},
                "HeartRate": {"value": 76, "unit": "bpm"},
            },
        )
        self.assertEqual(m2_resp.status, "experimental_prediction")
        self.assertIn(
            m2_resp.predicted_label, ("low risk", "mid risk", "high risk")
        )
        as_dict = m2_resp.to_dict()
        self.assertAlmostEqual(sum(as_dict["class_probabilities"].values()), 1.0, places=2)

    def test_missing_and_unverified_synthetic_inputs_return_incomplete_input(self) -> None:
        """Missing measurements or unverified demo-estimated values never trigger silent imputation."""
        missing_resp = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": {"value": 24, "unit": "years"},
                "SystolicBP": {"value": 120, "unit": "mmHg"},
                "DiastolicBP": {"value": 80, "unit": "mmHg"},
                # BS, BodyTemp, HeartRate intentionally omitted
            },
        )
        self.assertEqual(missing_resp.status, "incomplete_input")
        self.assertIsNone(missing_resp.predicted_label)
        assert missing_resp.validation is not None
        self.assertEqual(
            missing_resp.validation.missing_fields,
            ["BS", "BodyTemp", "HeartRate"],
        )

        # Synthetic / demo-estimated vitals rejected by default
        synthetic_payload = {
            "Age": {"value": 24, "unit": "years"},
            "SystolicBP": {
                "value": 120,
                "unit": "mmHg",
                "measurementStatus": "estimated_demo",
                "isSynthetic": True,
            },
            "DiastolicBP": {"value": 80, "unit": "mmHg"},
            "BS": {"value": 7.0, "unit": "mmol/L"},
            "BodyTemp": {"value": 98.6, "unit": "F"},
            "HeartRate": {"value": 78, "unit": "bpm"},
        }
        blocked = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload=synthetic_payload,
        )
        self.assertEqual(blocked.status, "incomplete_input")
        assert blocked.validation is not None
        self.assertIn("SystolicBP", blocked.validation.unverified_fields)

        # Explicitly allowing synthetic demo for isolated testing succeeds
        allowed_demo = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload=synthetic_payload,
            allow_synthetic_demo=True,
        )
        self.assertEqual(allowed_demo.status, "experimental_prediction")

    def test_invalid_values_and_physiological_inconsistencies_rejected(self) -> None:
        """Corrupted dataset values (HeartRate=7) and impossible combinations fail cleanly."""
        bad_hr = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": {"value": 25, "unit": "years"},
                "SystolicBP": {"value": 120, "unit": "mmHg"},
                "DiastolicBP": {"value": 80, "unit": "mmHg"},
                "BS": {"value": 7.0, "unit": "mmol/L"},
                "BodyTemp": {"value": 98.6, "unit": "F"},
                "HeartRate": {"value": 7, "unit": "bpm"},
            },
        )
        self.assertEqual(bad_hr.status, "invalid_input")
        self.assertIsNone(bad_hr.predicted_label)

        inverted_bp = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": {"value": 25, "unit": "years"},
                "SystolicBP": {"value": 80, "unit": "mmHg"},
                "DiastolicBP": {"value": 110, "unit": "mmHg"},
                "BS": {"value": 7.0, "unit": "mmol/L"},
                "BodyTemp": {"value": 98.6, "unit": "F"},
                "HeartRate": {"value": 76, "unit": "bpm"},
            },
        )
        self.assertEqual(inverted_bp.status, "invalid_input")

        bad_parity = self.patient_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "mother_age_years": 24,
                "parity": 3,
                "gravida": 2,
                "anc_visits": 4,
                "gestational_age_weeks": 30,
            },
        )
        self.assertEqual(bad_parity.status, "invalid_input")

    def test_unit_validation_mismatches_and_exact_conversion(self) -> None:
        """Missing units, wrong units, and unit-scale mismatches fail; valid mg/dL & °C match native scoring."""
        missing_unit = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": 25,
                "SystolicBP": 120,
                "DiastolicBP": 80,
                "BS": 7.0,
                "BodyTemp": 98.6,
                "HeartRate": 76,
            },
        )
        self.assertEqual(missing_unit.status, "invalid_input")

        scale_mismatch = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": {"value": 25, "unit": "years"},
                "SystolicBP": {"value": 120, "unit": "mmHg"},
                "DiastolicBP": {"value": 80, "unit": "mmHg"},
                "BS": {"value": 144.0, "unit": "mmol/L"},  # mg/dL number mislabeled as mmol/L
                "BodyTemp": {"value": 37.0, "unit": "F"},  # Celsius number mislabeled as F
                "HeartRate": {"value": 76, "unit": "bpm"},
            },
        )
        self.assertEqual(scale_mismatch.status, "invalid_input")
        assert scale_mismatch.validation is not None
        self.assertGreaterEqual(len(scale_mismatch.validation.validation_errors), 2)

        native_resp = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": {"value": 29, "unit": "years"},
                "SystolicBP": {"value": 120, "unit": "mmHg"},
                "DiastolicBP": {"value": 80, "unit": "mmHg"},
                "BS": {"value": 8.0, "unit": "mmol/L"},
                "BodyTemp": {"value": 98.6, "unit": "F"},
                "HeartRate": {"value": 78, "unit": "bpm"},
            },
        )
        frontend_unit_resp = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": {"value": 29, "unit": "years"},
                "SystolicBP": {"value": 120, "unit": "mmHg"},
                "DiastolicBP": {"value": 80, "unit": "mmHg"},
                "BS": {"value": 144.0, "unit": "mg/dL"},  # 144 / 18 = 8.0 mmol/L
                "BodyTemp": {"value": 37.0, "unit": "°C"},  # 37 * 9/5 + 32 = 98.6 °F
                "HeartRate": {"value": 78, "unit": "bpm"},
            },
        )
        self.assertEqual(frontend_unit_resp.status, "experimental_prediction")
        self.assertEqual(frontend_unit_resp.predicted_label, native_resp.predicted_label)
        self.assertEqual(
            frontend_unit_resp.class_probabilities, native_resp.class_probabilities
        )
        assert frontend_unit_resp.validation is not None
        self.assertEqual(
            frontend_unit_resp.validation.normalized_features["BS"], 8.0
        )
        self.assertEqual(
            frontend_unit_resp.validation.normalized_features["BodyTemp"], 98.6
        )

    def test_clinical_safety_layer_precedence(self) -> None:
        """Danger-sign protocols always override ML predictions and never declare a patient safe."""
        safety = ClinicalSafetyLayer()
        low_ml_with_danger = safety.evaluate(
            ml_predicted_label="low risk",
            reported_danger_signs=["vaginal_bleeding", "severe_headache"],
        )
        self.assertTrue(low_ml_with_danger.protocol_override_applied)
        self.assertEqual(
            low_ml_with_danger.triggered_danger_signs,
            ["vaginal_bleeding", "severe_headache"],
        )
        self.assertFalse(low_ml_with_danger.declares_patient_safe)
        self.assertTrue(low_ml_with_danger.requires_clinician_review)
        self.assertIsNone(low_ml_with_danger.diagnosis)
        self.assertIsNone(low_ml_with_danger.treatment_recommendation)

        # End-to-end service check: even if vitals look low-risk, danger sign overrides
        resp = self.risk_service.predict(
            patient_id="P001",
            actor=self.asha_actor,
            payload={
                "Age": {"value": 24, "unit": "years"},
                "SystolicBP": {"value": 110, "unit": "mmHg"},
                "DiastolicBP": {"value": 70, "unit": "mmHg"},
                "BS": {"value": 6.0, "unit": "mmol/L"},
                "BodyTemp": {"value": 98.6, "unit": "F"},
                "HeartRate": {"value": 72, "unit": "bpm"},
            },
            reported_danger_signs=["convulsions"],
        )
        assert resp.safety is not None
        self.assertTrue(resp.safety.protocol_override_applied)
        self.assertFalse(resp.safety.declares_patient_safe)

    def test_rbac_enforcement_pii_free_audit_and_offline_cache(self) -> None:
        """Enforce MOTHER/ASHA RBAC, redact PII in audit logs, and isolate offline cache storage."""
        denied_asha = self.risk_service.predict(
            patient_id="P001",
            actor=self.other_asha,
            payload={
                "Age": {"value": 25, "unit": "years"},
                "SystolicBP": {"value": 110, "unit": "mmHg"},
                "DiastolicBP": {"value": 70, "unit": "mmHg"},
                "BS": {"value": 6.0, "unit": "mmol/L"},
                "BodyTemp": {"value": 98.6, "unit": "F"},
                "HeartRate": {"value": 75, "unit": "bpm"},
            },
        )
        self.assertEqual(denied_asha.status, "access_denied")
        self.assertIsNone(denied_asha.predicted_label)

        denied_mother = self.patient_service.predict(
            patient_id="P001",
            actor=self.other_mother,
            payload={
                "mother_age_years": 25,
                "parity": 0,
                "gravida": 1,
                "anc_visits": 3,
                "gestational_age_weeks": 20,
            },
        )
        self.assertEqual(denied_mother.status, "access_denied")

        with tempfile.TemporaryDirectory() as tmpdir:
            cache_file = Path(tmpdir) / "ml_predictions_cache.json"
            cache = OfflinePredictionCache(cache_file)
            cached_service = MaternalRiskService(cache_adapter=cache)
            ok_resp = cached_service.predict(
                patient_id="P001",
                actor=self.asha_actor,
                payload={
                    "Age": {"value": 28, "unit": "years"},
                    "SystolicBP": {"value": 120, "unit": "mmHg"},
                    "DiastolicBP": {"value": 80, "unit": "mmHg"},
                    "BS": {"value": 7.0, "unit": "mmol/L"},
                    "BodyTemp": {"value": 98.6, "unit": "F"},
                    "HeartRate": {"value": 76, "unit": "bpm"},
                },
            )
            self.assertEqual(ok_resp.status, "experimental_prediction")

            # Authorized read works and preserves local-only & experimental flags
            records = cache.get_predictions_for_patient("P001", self.asha_actor)
            self.assertEqual(len(records), 1)
            self.assertEqual(records[0]["sync_status"], "local-only")
            self.assertTrue(records[0]["experimental_flag"])
            self.assertFalse(records[0]["declares_patient_safe"])

            # Unauthorized read fails with PermissionError
            with self.assertRaises(PermissionError):
                cache.get_predictions_for_patient("P001", self.other_asha)

            # Audit log contains zero measurement values or PII
            audit_json = json.dumps(cached_service.audit_events[-1])
            self.assertNotIn("SystolicBP", audit_json)
            self.assertNotIn("120", audit_json)


if __name__ == "__main__":
    unittest.main()
