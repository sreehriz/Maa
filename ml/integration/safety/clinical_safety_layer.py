"""Clinical safety guardrail layer wrapping experimental ML outputs."""

from __future__ import annotations

from typing import Sequence

from ml.integration.schemas.common_types import (
    EXPERIMENTAL_DISCLAIMER,
    SafetyAssessment,
)


class ClinicalSafetyLayer:
    """Enforces non-diagnostic, protocol-first safeguards around ML predictions.

    Rules:
    - Never invent clinical thresholds inside this layer; evaluate caller-provided
      approved clinical danger-sign flags.
    - Approved clinical danger-sign protocols ALWAYS override any ML prediction.
    - Never diagnose, prescribe treatment, delay referral, or declare a mother safe.
    """

    def evaluate(
        self,
        *,
        ml_predicted_label: str | None,
        reported_danger_signs: Sequence[str] | None = None,
    ) -> SafetyAssessment:
        """Apply clinical safety rules to an experimental ML prediction."""
        active_signs = [
            str(sign).strip()
            for sign in (reported_danger_signs or ())
            if str(sign).strip()
        ]

        if active_signs:
            guidance = (
                "Approved clinical danger-sign protocol overrides experimental ML output "
                f"(ML screening label was '{ml_predicted_label or 'unavailable'}'). "
                "Follow standard maternal referral and clinician escalation protocols immediately."
            )
            return SafetyAssessment(
                protocol_override_applied=True,
                triggered_danger_signs=active_signs,
                clinical_guidance=guidance,
                experimental_disclaimer=EXPERIMENTAL_DISCLAIMER,
                diagnosis=None,
                treatment_recommendation=None,
                declares_patient_safe=False,
                requires_clinician_review=True,
            )

        guidance = (
            "Experimental screening indicator only — not a medical diagnosis or clearance. "
            "Continue standard antenatal care, danger-sign checks, and clinician review "
            "even when ML screening indicates lower risk."
        )
        return SafetyAssessment(
            protocol_override_applied=False,
            triggered_danger_signs=[],
            clinical_guidance=guidance,
            experimental_disclaimer=EXPERIMENTAL_DISCLAIMER,
            diagnosis=None,
            treatment_recommendation=None,
            declares_patient_safe=False,
            requires_clinician_review=True,
        )
