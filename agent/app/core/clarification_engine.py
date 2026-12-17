"""Clarification and safe contextual-reference resolution engine (Stage 2.2).

Distinguishes missing conversational parameters (which trigger a polite single-turn
clarification question and preserve context to continue) from malformed values
or unauthorized requests. Never guesses missing dates, patients, or clinical measurements.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from agent.app.core.conversation_context import (
    ConversationSession,
    PendingClarificationRecord,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from agent.app.tools.base_tool import BaseTool

_ISO_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_PATIENT_ID_RE = re.compile(r"\b(P\d{2,5})\b", re.I)

_CANCEL_PHRASES = frozenset(
    {
        "cancel",
        "stop",
        "never mind",
        "nevermind",
        "forget it",
        "skip",
        "dont",
        "don't",
    }
)

_MOTHER_QUESTIONS: dict[str, dict[str, str]] = {
    "due_date": {
        "en": "Which date would you like me to set that reminder for (for example YYYY-MM-DD, today, or tomorrow)?",
        "kn": "ಈ ಜ್ಞಾಪನೆಯನ್ನು ಯಾವ ದಿನಾಂಕಕ್ಕೆ ಹೊಂದಿಸಬೇಕು (ಉದಾಹರಣೆಗೆ ಇಂದು, ನಾಳೆ, ಅಥವಾ YYYY-MM-DD)?",
        "ml": "ഈ ഓർമ്മപ്പെടുത്തൽ ഏത് തീയതിയിലേക്കാണ് വെക്കേണ്ടത് (ഉദാഹരണത്തിന് ഇന്ന്, നാളെ, അല്ലെങ്കിൽ YYYY-MM-DD)?",
        "hi": "आप यह रिमाइंडर किस तारीख के लिए सेट करना चाहेंगी (जैसे आज, कल, या YYYY-MM-DD)?",
        "tcy": "ಈ ಜ್ಞಾಪನೆನ್ ಏಪಗ್ ಸೆಟ್ ಮಲ್ಪೊಡು (ಇನಿ, ಎಲ್ಯ, ಅತ್ತ್ಂಡ YYYY-MM-DD)?",
    },
    "title": {
        "en": "What would you like me to remind you about?",
        "kn": "ಯಾವ ವಿಷಯದ ಬಗ್ಗೆ ನಾನು ನಿಮಗೆ ನೆನಪಿಸಬೇಕು?",
        "ml": "എന്തിനെക്കുറിച്ചാണ് ഞാൻ നിങ്ങളെ ഓർമ്മിപ്പിക്കേണ്ടത്?",
        "hi": "मैं आपको किस बात की याद दिलाऊं?",
        "tcy": "ದಾದ ವಿಷಯೊನು ಯಾನ್ ನೆನಪು ಮಲ್ಪೊಡು?",
    },
    "topic": {
        "en": "What would you like me to share with your ASHA worker?",
        "kn": "ನಿಮ್ಮ ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ಯಾವ ವಿಷಯವನ್ನು ತಿಳಿಸಬೇಕು?",
        "ml": "നിങ്ങളുടെ ആശാ വർക്കറോട് എന്താണ് അറിയിക്കേണ്ടത്?",
        "hi": "आप अपनी आशा कार्यकर्ता को क्या संदेश भेजना चाहती हैं?",
        "tcy": "ನಿಕ್ಲೆನ ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗ್ ದಾದ ವಿಷಯ ಪನೊಡು?",
    },
}

_ASHA_QUESTIONS: dict[str, str] = {
    "patient_id": "Which assigned mother is this for? Please share her patient ID (e.g., P001).",
    "visit_date": "What is the antenatal visit date (YYYY-MM-DD or 'today')?",
    "visit_type": "What type of visit is this (home-visit, health-centre-visit, hospital-visit, or other)?",
    "due_date": "What due date should be saved for this reminder (YYYY-MM-DD, 'today', 'tomorrow', or 'next Monday')?",
    "title": "What is the short reminder title?",
    "reminder_id": "Which reminder ID (e.g., REM-0001) would you like to update?",
    "protocol_trigger": "What approved follow-up or warning observation is the referral reason based on?",
    "topic": "What follow-up topic should be sent regarding this mother?",
}

_WEEKDAY_MAP: dict[str, int] = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}

_SENSITIVE_REQUIRE_EXPLICIT_PATIENT = frozenset({"record_antenatal_visit"})


def _default_today() -> date:
    return datetime.now(timezone.utc).date()


class ClarificationEngine:
    """Handles incomplete instructions, safe relative dates, and follow-up resumption."""

    def __init__(self, today_fn: Callable[[], date] | None = None) -> None:
        self._today_fn = today_fn or _default_today

    @staticmethod
    def is_cancellation(user_text: str) -> bool:
        """Detect explicit user cancellation of an ongoing clarification prompt."""
        cleaned = user_text.strip().lower()
        return cleaned in _CANCEL_PHRASES or cleaned.startswith("cancel ")

    def resolve_safe_relative_date(
        self,
        raw_value: Any,
        session: ConversationSession,
    ) -> Any:
        """Resolve only unambiguous relative date terms anchored by today or session context."""
        if not isinstance(raw_value, str):
            return raw_value
        token = raw_value.strip().lower()
        today = self._today_fn()
        if token == "today":
            return today.isoformat()
        if token == "tomorrow":
            return (today + timedelta(days=1)).isoformat()
        if token in (
            "previous day",
            "the previous day",
            "day before",
            "day before that appointment",
            "day before appointment",
            "one day before",
        ):
            if session.last_appointment_date:
                try:
                    appt_day = date.fromisoformat(session.last_appointment_date)
                    return (appt_day - timedelta(days=1)).isoformat()
                except ValueError:
                    return None
            return None
        return raw_value

    def apply_contextual_argument_resolution(
        self,
        *,
        tool_name: str,
        raw_arguments: dict[str, Any],
        session: ConversationSession,
    ) -> dict[str, Any]:
        """Resolve safe relative date anchors without inventing missing values."""
        updated = dict(raw_arguments)
        for date_key in ("due_date", "visit_date"):
            if date_key in updated and updated[date_key] is not None:
                resolved = self.resolve_safe_relative_date(updated[date_key], session)
                if resolved is None:
                    updated.pop(date_key, None)
                else:
                    updated[date_key] = resolved
        return updated

    def _question_for_field(
        self,
        *,
        field_name: str,
        portal: str,
        language_code: str,
        llm_question: str | None = None,
    ) -> str:
        if llm_question and llm_question.strip():
            return llm_question.strip()
        if portal == "MOTHER" and field_name in _MOTHER_QUESTIONS:
            lang_map = _MOTHER_QUESTIONS[field_name]
            return lang_map.get(language_code, lang_map["en"])
        return _ASHA_QUESTIONS.get(
            field_name,
            f"Could you provide the missing '{field_name}' detail so I can continue?",
        )

    def detect_missing_required_fields(
        self,
        *,
        tool: BaseTool,
        cleaned_args: dict[str, Any],
        identity: TrustedActorIdentity,
        session: ConversationSession,
        intent_name: str,
        language_code: str,
        llm_clarification_question: str | None = None,
    ) -> PendingClarificationRecord | None:
        """Return PendingClarificationRecord when required arguments are genuinely absent.

        Non-empty malformed values (e.g., invalid date syntax) are intentionally left to
        Pydantic Schema Validation so validation errors are never masked as clarifications.
        """
        missing: list[str] = []
        fields = tool.spec.input_schema.model_fields

        for fname, field_info in fields.items():
            val = cleaned_args.get(fname)
            is_empty = val is None or (isinstance(val, str) and not val.strip())

            if fname == "patient_id":
                if identity.actor.role == "MOTHER":
                    continue
                if is_empty:
                    # Sensitive writes never proceed silently from ambiguous context.
                    if tool.spec.name in _SENSITIVE_REQUIRE_EXPLICIT_PATIENT:
                        if not session.active_patient_id:
                            missing.append("patient_id")
                    elif not session.active_patient_id:
                        missing.append("patient_id")
                continue

            if field_info.is_required() and is_empty:
                missing.append(fname)

        if not missing:
            return None

        first_missing = missing[0]
        question = self._question_for_field(
            field_name=first_missing,
            portal=identity.portal,
            language_code=language_code,
            llm_question=llm_clarification_question,
        )
        return PendingClarificationRecord(
            original_intent=intent_name,
            tool_name=tool.spec.name,
            partial_arguments=dict(cleaned_args),
            missing_fields=tuple(missing),
            asked_field=first_missing,
            clarification_question=question,
        )

    def try_merge_clarification_reply(
        self,
        *,
        pending: PendingClarificationRecord,
        user_text: str,
        session: ConversationSession,
    ) -> dict[str, Any] | None:
        """Extract asked parameter from a concise follow-up turn to resume the original request."""
        cleaned = user_text.strip()
        if not cleaned:
            return None

        updated = dict(pending.partial_arguments)
        field = pending.asked_field

        if field in ("due_date", "visit_date"):
            iso_match = _ISO_DATE_RE.search(cleaned)
            if iso_match:
                updated[field] = iso_match.group(1)
                return updated
            resolved = self.resolve_safe_relative_date(cleaned, session)
            if isinstance(resolved, str) and _ISO_DATE_RE.fullmatch(resolved):
                updated[field] = resolved
                return updated
            return None

        if field == "patient_id":
            pid_match = _PATIENT_ID_RE.search(cleaned)
            if pid_match:
                updated["patient_id"] = pid_match.group(1).upper()
                return updated
            return None

        if field == "visit_type":
            lower = cleaned.lower().replace(" ", "-")
            for allowed in ("home-visit", "health-centre-visit", "hospital-visit", "other"):
                if allowed in lower:
                    updated["visit_type"] = allowed
                    return updated
            return None

        if field in ("title", "topic"):
            if len(cleaned) >= 2:
                updated[field] = cleaned[:120]
                return updated

        return None
