"""Unit and inference verification tests for Model 2 (Maternal Health Risk Classification)."""

from __future__ import annotations

import unittest

from ml.src.data_prep.audit_and_clean import RISK_FEATURES
from ml.src.risk_model.predict import (
    CLINICAL_SAFETY_DISCLAIMER,
    load_risk_model,
    predict_maternal_risk_level,
)


class TestMaternalRiskLevelModel(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.model = load_risk_model()

    def test_loaded_pipeline_feature_names(self) -> None:
        features = list(self.model.feature_names_in_)
        self.assertEqual(features, RISK_FEATURES)

    def test_valid_synthetic_high_and_low_risk_samples(self) -> None:
        high_sample = {
            "Age": 34,
            "SystolicBP": 145,
            "DiastolicBP": 95,
            "BS": 16.0,
            "BodyTemp": 100.0,
            "HeartRate": 88,
        }
        low_sample = {
            "Age": 23,
            "SystolicBP": 110,
            "DiastolicBP": 70,
            "BS": 6.8,
            "BodyTemp": 98.0,
            "HeartRate": 74,
        }

        res_high = predict_maternal_risk_level(high_sample, model=self.model)
        res_low = predict_maternal_risk_level(low_sample, model=self.model)

        for res in (res_high, res_low):
            self.assertIn(
                res["predicted_class"], {"low risk", "mid risk", "high risk"}
            )
            self.assertEqual(res["safety_disclaimer"], CLINICAL_SAFETY_DISCLAIMER)
            self.assertTrue(res["is_synthetic_test_input"])
            self.assertAlmostEqual(
                sum(res["class_probabilities"].values()), 1.0, places=3
            )

    def test_invalid_bp_order_and_missing_values_rejected(self) -> None:
        with self.assertRaises(ValueError):
            predict_maternal_risk_level(
                {
                    "Age": 25,
                    "SystolicBP": 90,
                    "DiastolicBP": 110,  # Diastolic >= Systolic invalid
                    "BS": 7.5,
                    "BodyTemp": 98.0,
                    "HeartRate": 75,
                },
                model=self.model,
            )

        with self.assertRaises(ValueError):
            predict_maternal_risk_level(
                {
                    "Age": 25,
                    "SystolicBP": 120,
                    "DiastolicBP": 80,
                    "BS": 7.5,
                    "BodyTemp": 98.0,
                    # Missing HeartRate
                },
                model=self.model,
            )

        with self.assertRaises(ValueError):
            predict_maternal_risk_level(
                {
                    "Age": 25,
                    "SystolicBP": 120,
                    "DiastolicBP": 80,
                    "BS": 7.5,
                    "BodyTemp": 98.0,
                    "HeartRate": 7,  # Below physiological validation bound [35, 200]
                },
                model=self.model,
            )


if __name__ == "__main__":
    unittest.main()
