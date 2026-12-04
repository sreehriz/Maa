"""Automated endpoint, auth, RBAC, safety, and error-handling tests for ml.api."""

from __future__ import annotations

import unittest

from fastapi.testclient import TestClient

from ml.api.app import MlServiceRegistry, create_app
from ml.integration.schemas.common_types import EXPERIMENTAL_STATUS


class TestMotherMlFastApi(unittest.TestCase):
    """Verifies FastAPI endpoints, strict RBAC, error isolation, and safety flags."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.app = create_app()
        cls.client = TestClient(cls.app)

    def _get_token(self, role: str, actor_id: str) -> str:
        resp = self.client.post(
            "/api/ml/dev-auth/session",
            json={"role": role, "actor_id": actor_id},
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertTrue(body["dev_only_auth_adapter"])
        return body["access_token"]

    def test_health_and_models_endpoints_sanitized(self) -> None:
        """Health and model cards expose metadata cleanly without filesystem paths."""
        health = self.client.get("/api/ml/health")
        self.assertEqual(health.status_code, 200)
        h_json = health.json()
        self.assertEqual(h_json["status"], "ok")
        self.assertTrue(h_json["experimental_flag"])
        self.assertFalse(h_json["clinically_validated"])
        self.assertEqual(
            h_json["services"],
            {
                "patient_high_risk_service": "ready",
                "maternal_risk_classification_service": "ready",
            },
        )

        models_resp = self.client.get("/api/ml/models")
        self.assertEqual(models_resp.status_code, 200)
        m_json = models_resp.json()
        self.assertEqual(len(m_json["models"]), 2)
        names = {m["service_name"] for m in m_json["models"]}
        self.assertEqual(
            names,
            {"patient_high_risk_service", "maternal_risk_classification_service"},
        )
        raw_text = models_resp.text.lower()
        self.assertNotIn("c:\\", raw_text)
        self.assertNotIn(".joblib", raw_text)

    def test_both_endpoints_valid_and_unit_conversion(self) -> None:
        """Assigned ASHA worker can invoke both endpoints cleanly with unit normalization."""
        token = self._get_token("ASHA_WORKER", "ASHA001")
        headers = {"Authorization": f"Bearer {token}"}

        m1 = self.client.post(
            "/api/ml/patient-high-risk/predict",
            headers=headers,
            json={
                "patient_id": "P001",
                "features": {
                    "mother_age_years": 30,
                    "parity": 1,
                    "gravida": 2,
                    "anc_visits": 4,
                    "gestational_age_weeks": 38,
                },
            },
        )
        self.assertEqual(m1.status_code, 200)
        m1_json = m1.json()
        self.assertEqual(m1_json["status"], "experimental_prediction")
        self.assertIn(m1_json["predicted_label"], ("Yes", "No"))
        self.assertEqual(m1_json["validation_status"], EXPERIMENTAL_STATUS)
        self.assertFalse(m1_json["safety"]["declares_patient_safe"])

        # Model 2 using Mother frontend units (mg/dL & degC)
        m2 = self.client.post(
            "/api/ml/maternal-risk/predict",
            headers=headers,
            json={
                "patient_id": "P001",
                "features": {
                    "Age": {"value": 30, "unit": "years"},
                    "SystolicBP": {"value": 118, "unit": "mmHg"},
                    "DiastolicBP": {"value": 76, "unit": "mmHg"},
                    "BS": {"value": 126, "unit": "mg/dL"},
                    "BodyTemp": {"value": 37.0, "unit": "°C"},
                    "HeartRate": {"value": 76, "unit": "bpm"},
                },
                "reported_danger_signs": ["vaginal_bleeding"],
            },
        )
        self.assertEqual(m2.status_code, 200)
        m2_json = m2.json()
        self.assertEqual(m2_json["status"], "experimental_prediction")
        self.assertIn(
            m2_json["predicted_label"], ("low risk", "mid risk", "high risk")
        )
        self.assertEqual(m2_json["validation"]["normalized_features"]["BS"], 7.0)
        self.assertEqual(
            m2_json["validation"]["normalized_features"]["BodyTemp"], 98.6
        )
        self.assertTrue(m2_json["safety"]["protocol_override_applied"])
        self.assertEqual(
            m2_json["safety"]["triggered_danger_signs"], ["vaginal_bleeding"]
        )
        self.assertIsNone(m2_json["safety"]["diagnosis"])
        self.assertFalse(m2_json["safety"]["declares_patient_safe"])

    def test_invalid_and_incomplete_inputs_handled_safely(self) -> None:
        """Missing values return incomplete_input; invalid vitals return HTTP 422."""
        token = self._get_token("ASHA_WORKER", "ASHA001")
        headers = {"Authorization": f"Bearer {token}"}

        incomplete = self.client.post(
            "/api/ml/maternal-risk/predict",
            headers=headers,
            json={
                "patient_id": "P001",
                "features": {
                    "Age": {"value": 24, "unit": "years"},
                    "SystolicBP": {
                        "value": 115,
                        "unit": "mmHg",
                        "measurementStatus": "estimated_demo",
                        "isSynthetic": True,
                    },
                },
            },
        )
        self.assertEqual(incomplete.status_code, 200)
        inc_json = incomplete.json()
        self.assertEqual(inc_json["status"], "incomplete_input")
        self.assertIsNone(inc_json["predicted_label"])
        self.assertIn("SystolicBP", inc_json["validation"]["unverified_fields"])

        invalid_hr = self.client.post(
            "/api/ml/maternal-risk/predict",
            headers=headers,
            json={
                "patient_id": "P001",
                "features": {
                    "Age": {"value": 25, "unit": "years"},
                    "SystolicBP": {"value": 120, "unit": "mmHg"},
                    "DiastolicBP": {"value": 80, "unit": "mmHg"},
                    "BS": {"value": 7.0, "unit": "mmol/L"},
                    "BodyTemp": {"value": 98.6, "unit": "F"},
                    "HeartRate": {"value": 7, "unit": "bpm"},
                },
            },
        )
        self.assertEqual(invalid_hr.status_code, 422)
        self.assertEqual(invalid_hr.json()["status"], "invalid_input")
        self.assertIsNone(invalid_hr.json()["predicted_label"])

    def test_auth_and_cross_patient_rbac_enforced_server_side(self) -> None:
        """Unauthenticated, tampered, spoofed, and cross-patient requests are rejected."""
        unauth = self.client.post(
            "/api/ml/patient-high-risk/predict",
            json={"patient_id": "P001", "features": {}},
        )
        self.assertEqual(unauth.status_code, 401)

        tampered = self.client.post(
            "/api/ml/patient-high-risk/predict",
            headers={"Authorization": "Bearer invalid.signature"},
            json={"patient_id": "P001", "features": {}},
        )
        self.assertEqual(tampered.status_code, 401)

        # ASHA001 tries to access P031 (assigned to ASHA004 on the server)
        asha1_token = self._get_token("ASHA_WORKER", "ASHA001")
        cross_asha = self.client.post(
            "/api/ml/patient-high-risk/predict",
            headers={"Authorization": f"Bearer {asha1_token}"},
            json={
                "patient_id": "P031",
                "features": {
                    "mother_age_years": 25,
                    "parity": 1,
                    "gravida": 2,
                    "anc_visits": 3,
                    "gestational_age_weeks": 32,
                },
            },
        )
        self.assertEqual(cross_asha.status_code, 403)
        self.assertEqual(cross_asha.json()["status"], "access_denied")

        # Client attempting to inject assigned_patient_ids is rejected with 422
        spoofed_body = self.client.post(
            "/api/ml/patient-high-risk/predict",
            headers={"Authorization": f"Bearer {asha1_token}"},
            json={
                "patient_id": "P031",
                "assigned_patient_ids": ["P031"],
                "features": {},
            },
        )
        self.assertEqual(spoofed_body.status_code, 422)

        # Mother can access own P001 record, denied P002
        mother_token = self._get_token("MOTHER", "P001")
        own_ok = self.client.post(
            "/api/ml/patient-high-risk/predict",
            headers={"Authorization": f"Bearer {mother_token}"},
            json={
                "patient_id": "P001",
                "features": {
                    "mother_age_years": 30,
                    "parity": 1,
                    "gravida": 2,
                    "anc_visits": 4,
                    "gestational_age_weeks": 38,
                },
            },
        )
        self.assertEqual(own_ok.status_code, 200)

        other_mother = self.client.post(
            "/api/ml/patient-high-risk/predict",
            headers={"Authorization": f"Bearer {mother_token}"},
            json={
                "patient_id": "P002",
                "features": {
                    "mother_age_years": 22,
                    "parity": 1,
                    "gravida": 1,
                    "anc_visits": 4,
                    "gestational_age_weeks": 39,
                },
            },
        )
        self.assertEqual(other_mother.status_code, 403)

        # Supervisor can access patients across ASHA clusters
        sup_token = self._get_token("SUPERVISOR", "SUP001")
        sup_ok = self.client.post(
            "/api/ml/patient-high-risk/predict",
            headers={"Authorization": f"Bearer {sup_token}"},
            json={
                "patient_id": "P031",
                "features": {
                    "mother_age_years": 26,
                    "parity": 0,
                    "gravida": 1,
                    "anc_visits": 4,
                    "gestational_age_weeks": 35,
                },
            },
        )
        self.assertEqual(sup_ok.status_code, 200)

    def test_model_loading_failure_returns_sanitized_503(self) -> None:
        """Broken model loader degrades gracefully with 503 and zero path exposure."""

        def _broken_factory():
            raise FileNotFoundError(r"C:\secret\server\path\broken_model.joblib")

        broken_registry = MlServiceRegistry(
            patient_service_factory=_broken_factory,
            risk_service_factory=_broken_factory,
        )
        broken_app = create_app(service_registry=broken_registry)
        broken_client = TestClient(broken_app)

        health = broken_client.get("/api/ml/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "degraded")
        self.assertEqual(
            health.json()["services"]["patient_high_risk_service"], "unavailable"
        )

        token_resp = broken_client.post(
            "/api/ml/dev-auth/session",
            json={"role": "ASHA_WORKER", "actor_id": "ASHA001"},
        )
        token = token_resp.json()["access_token"]
        pred = broken_client.post(
            "/api/ml/patient-high-risk/predict",
            headers={"Authorization": f"Bearer {token}"},
            json={"patient_id": "P001", "features": {}},
        )
        self.assertEqual(pred.status_code, 503)
        body_text = pred.text.lower()
        self.assertNotIn("secret", body_text)
        self.assertNotIn(".joblib", body_text)


if __name__ == "__main__":
    unittest.main()
