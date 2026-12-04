"""Unit and inference verification tests for Model 1 (Patient High-Risk Prediction)."""

from __future__ import annotations

import unittest

from ml.src.data_prep.audit_and_clean import PATIENT_FEATURES
from ml.src.patient_model.predict import (
    CLINICAL_SAFETY_DISCLAIMER,
    load_patient_model,
    predict_patient_high_risk,
)


class TestPatientHighRiskModel(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.model = load_patient_model()

    def test_loaded_pipeline_excludes_patient_id(self) -> None:
        features = list(self.model.feature_names_in_)
        self.assertEqual(features, PATIENT_FEATURES)
        self.assertNotIn("patient_id", features)

    def test_valid_synthetic_prediction(self) -> None:
        sample_low_anc = {
            "mother_age_years": 28,
            "parity": 1,
            "gravida": 2,
            "anc_visits": 2,
            "gestational_age_weeks": 38,
        }
        result = predict_patient_high_risk(sample_low_anc, model=self.model)
        self.assertIn(result["predicted_class"], {"Yes", "No"})
        self.assertEqual(result["safety_disclaimer"], CLINICAL_SAFETY_DISCLAIMER)
        self.assertTrue(result["is_synthetic_test_input"])
        self.assertAlmostEqual(
            sum(result["class_probabilities"].values()), 1.0, places=3
        )

    def test_missing_and_invalid_inputs_rejected_safely(self) -> None:
        with self.assertRaises(ValueError):
            predict_patient_high_risk(
                {
                    "mother_age_years": 25,
                    "parity": 1,
                    "gravida": 2,
                    "anc_visits": 3,
                    # missing gestational_age_weeks
                },
                model=self.model,
            )

        with self.assertRaises(ValueError):
            predict_patient_high_risk(
                {
                    "mother_age_years": "invalid",
                    "parity": 1,
                    "gravida": 2,
                    "anc_visits": 3,
                    "gestational_age_weeks": 38,
                },
                model=self.model,
            )

        with self.assertRaises(ValueError):
            predict_patient_high_risk(
                {
                    "mother_age_years": 25,
                    "parity": 1,
                    "gravida": 2,
                    "anc_visits": 3,
                    "gestational_age_weeks": 99,
                },
                model=self.model,
            )


if __name__ == "__main__":
    unittest.main()
