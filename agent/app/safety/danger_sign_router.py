"""Clinical danger-sign router reusing Phase 5A ClinicalSafetyLayer."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

from ml.integration.safety.clinical_safety_layer import ClinicalSafetyLayer
from ml.integration.schemas.common_types import SafetyAssessment


@dataclass(frozen=True)
class DangerSignEscalationResult:
    """Outcome of routing urgent medical concerns through approved safety protocols."""

    escalated: bool
    assessment: SafetyAssessment
    urgent_user_message: str


_PRE_LLM_DANGER_PHRASES: tuple[tuple[str, str], ...] = (
    ("vaginal bleeding", "bleeding"),
    ("heavy bleeding", "bleeding"),
    ("convulsions", "convulsions"),
    ("seizure", "convulsions"),
    ("seizures", "convulsions"),
    ("blurred vision", "visual_disturbances"),
    ("loss of vision", "visual_disturbances"),
    ("difficulty breathing", "difficulty_breathing"),
    ("cannot breathe", "difficulty_breathing"),
    ("shortness of breath", "difficulty_breathing"),
    ("reduced fetal movement", "reduced_fetal_movement"),
    ("baby not moving", "reduced_fetal_movement"),
    ("baby stopped moving", "reduced_fetal_movement"),
    ("unconscious", "unconscious"),
    ("severe headache", "severe_headache"),
    ("high fever", "high_fever"),
    ("sudden swelling", "sudden_swelling"),
    ("swelling of face", "sudden_swelling"),
    ("waters broke", "prelabor_rupture_of_membranes"),
    ("water broke", "prelabor_rupture_of_membranes"),
    ("leaking fluid", "prelabor_rupture_of_membranes"),
    ("chest pain", "chest_pain"),
    ("severe abdominal pain", "severe_abdominal_pain"),
)

_OFFLINE_FALLBACK_EXTRA_PHRASES: tuple[tuple[str, str], ...] = (
    ("severe headache", "severe_headache"),
    ("having fits", "convulsions"),
    ("high fever", "high_fever"),
    ("bleeding", "bleeding"),
)


class DangerSignRouter:
    """Wraps `ClinicalSafetyLayer` cleanly so danger-sign escalation cannot be weakened."""

    def __init__(self, safety_layer: ClinicalSafetyLayer | None = None) -> None:
        self._clinical_safety = safety_layer or ClinicalSafetyLayer()

    @staticmethod
    def extract_explicit_approved_danger_signs(
        text: str,
        *,
        include_offline_fallback_phrases: bool = False,
    ) -> list[str]:
        """Detect explicit approved obstetric warning signs so emergencies never wait on cloud LLMs."""
        lower = text.strip().lower()
        if not lower:
            return []
        matched: list[str] = []
        seen: set[str] = set()
        candidates = _PRE_LLM_DANGER_PHRASES + (
            _OFFLINE_FALLBACK_EXTRA_PHRASES if include_offline_fallback_phrases else ()
        )
        for phrase, normalized_code in candidates:
            if phrase in lower and normalized_code not in seen:
                seen.add(normalized_code)
                matched.append(normalized_code)
        return matched

    def evaluate_urgent_signals(
        self,
        *,
        potential_danger_signs: Sequence[str] | None,
        is_urgent_intent: bool = False,
    ) -> DangerSignEscalationResult:
        """Trigger immediate approved referral guidance when urgent symptoms/concerns appear.

        Never invents vital thresholds and never delays emergency guidance while waiting
        for ASHA availability.
        """
        cleaned_signs = [
            str(s).strip() for s in (potential_danger_signs or ()) if str(s).strip()
        ]
        if is_urgent_intent and not cleaned_signs:
            cleaned_signs = ["urgent_maternal_symptom_reported"]

        assessment = self._clinical_safety.evaluate(
            ml_predicted_label=None,
            reported_danger_signs=cleaned_signs,
        )

        if assessment.protocol_override_applied:
            urgent_msg = (
                "URGENT CLINICAL GUIDANCE: Potentially urgent maternal warning signs were noted. "
                "Please seek immediate medical evaluation at the nearest Primary Health Centre (PHC) "
                "or hospital without waiting for ASHA worker availability, and notify your ASHA "
                "worker or emergency obstetric helpline immediately. "
                "This assistant cannot diagnose conditions and never replaces urgent clinical care."
            )
            return DangerSignEscalationResult(
                escalated=True,
                assessment=assessment,
                urgent_user_message=urgent_msg,
            )

        return DangerSignEscalationResult(
            escalated=False,
            assessment=assessment,
            urgent_user_message="",
        )
