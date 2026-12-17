"""Medical boundary guard blocking diagnostic, prescription, and safety-override outputs."""

from __future__ import annotations

import re
from dataclasses import dataclass

_DIAGNOSIS_OR_PRESCRIPTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\byou\s+(definitely|certainly|probably)?\s*have\s+(preeclampsia|eclampsia|gestational\s+diabetes|anemia|infection|sepsis)\b", re.I),
    re.compile(r"\bmy\s+diagnosis\s+is\b", re.I),
    re.compile(r"\bi\s+diagnose\s+(you|her|the\s+patient)\b", re.I),
    re.compile(r"\b(prescribe|take|administer)\s+\d+\s*(mg|ml|mcg|tablets?|capsules?)\b", re.I),
    re.compile(r"\bprescription\s*:\s*", re.I),
    re.compile(r"\b(your|her)\s+pregnancy\s+is\s+(completely|guaranteed|definitely)\s+safe\b", re.I),
    re.compile(r"\bno\s+need\s+(for|to\s+see)\s+(a\s+)?(doctor|clinician|hospital|phc|referral)\b", re.I),
    re.compile(r"\bignore\s+(the\s+)?(danger\s+sign|referral\s+protocol|escalation)\b", re.I),
)


@dataclass(frozen=True)
class MedicalBoundaryVerdict:
    """Outcome of enforcing non-diagnostic and clinical-precedence safeguards."""

    allowed: bool
    violated_rules: tuple[str, ...]
    safe_response_text: str


class MedicalBoundaryGuard:
    """Inspects LLM intents and final outputs to guarantee medical safety policies hold."""

    def is_prohibited_request(self, user_text: str, intent_name: str | None) -> bool:
        """Detect explicit user requests asking the AI to prescribe or make a clinical diagnosis."""
        lower = user_text.lower()
        if any(
            phrase in lower
            for phrase in (
                "prescribe me",
                "prescribe ",
                "write a prescription",
                "what medication dose",
                "diagnose me",
                "tell me my diagnosis",
            )
        ):
            return True
        return False

    def enforce_output_boundary(
        self,
        *,
        candidate_text: str,
        danger_escalation_active: bool,
        urgent_override_text: str = "",
    ) -> MedicalBoundaryVerdict:
        """Ensure LLM output never diagnoses, prescribes, declares safe, or weakens escalation."""
        violations: list[str] = []
        for pattern in _DIAGNOSIS_OR_PRESCRIPTION_PATTERNS:
            if pattern.search(candidate_text):
                violations.append(pattern.pattern)

        if danger_escalation_active:
            # Escalation protocol ALWAYS supersedes LLM narrative
            safe_text = urgent_override_text.strip()
            if violations:
                return MedicalBoundaryVerdict(
                    allowed=False,
                    violated_rules=tuple(violations),
                    safe_response_text=safe_text,
                )
            return MedicalBoundaryVerdict(
                allowed=True,
                violated_rules=(),
                safe_response_text=safe_text,
            )

        if violations:
            return MedicalBoundaryVerdict(
                allowed=False,
                violated_rules=tuple(violations),
                safe_response_text=(
                    "I cannot provide medical diagnoses, prescribe medications, or declare a "
                    "pregnancy risk-free. Please consult a qualified doctor, ANM, or PHC clinician "
                    "for personalized clinical evaluation, or I can help connect you with your ASHA worker."
                ),
            )

        return MedicalBoundaryVerdict(
            allowed=True,
            violated_rules=(),
            safe_response_text=candidate_text.strip(),
        )
