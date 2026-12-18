"""Conversational AI 2.0 Sub-stage C: Auto Language Detection, Switching & Tulu Separation Tests."""

from __future__ import annotations

import unittest

from agent.app.agents.mother_agent import MOTHER_AGENT_CONFIG
from agent.app.core.language_router import LanguageRouter
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.data.dev_seed import build_dev_synthetic_clinic_store
from agent.app.providers.llm.base_provider import LLMGenerationRequest, LLMProvider, LLMProviderCapabilities
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


class _MultilingualEchoMockLLM(LLMProvider):
    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="mock_multilingual",
            is_configured=True,
            supports_offline=False,
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict:
        msg = request.user_message
        lang = "en"
        if any("\u0D00" <= ch <= "\u0D7F" for ch in msg):
            lang = "ml"
        elif any("\u0900" <= ch <= "\u097F" for ch in msg):
            lang = "hi"
        elif any(w in msg.lower() for w in ("yank", "tulu", "bodchi")):
            lang = "tcy"
        elif any("\u0C80" <= ch <= "\u0CFF" for ch in msg):
            lang = "kn"
        return {
            "intent": "educational_question",
            "scope": "in_scope",
            "confidence": 0.94,
            "detected_language": lang,
            "knowledge_query": "mother portal",
        }

    def generate_response(self, request: LLMGenerationRequest) -> str:
        replies = {
            "en": "Your antenatal checkup (BP and ANC monitoring) helps track pregnancy safely.",
            "kn": "ನಿಮ್ಮ ANC ತಪಾಸಣೆ (BP 120/80 mmHg) ಗರ್ಭಿಣಿ ಆರೈಕೆಗೆ ಸಹಾಯ ಮಾಡುತ್ತದೆ.",
            "ml": "നിങ്ങളുടെ ANC പരിശോധന (BP 120/80 mmHg) ഗർഭകാല സുരക്ഷയ്ക്ക് സഹായിക്കുന്നു.",
            "hi": "आपकी ANC जांच (BP 120/80 mmHg) गर्भावस्था की देखभाल में मदद करती है।",
            "tcy": "ನಿಕ್ಲೆನ ANC ತಪಾಸಣೆ (BP 120/80 mmHg) ಆರೈಕೆಗ್ ಸಹಾಯ ಮಲ್ಪುಂಡು.",
        }
        return replies.get(request.preferred_language, replies["en"])


class TestStage20MultilingualAutoAndTulu(unittest.TestCase):
    """Validates 5-language auto switching, history continuity, and Tulu separation."""

    def test_01_auto_normalize_and_tulu_never_relabeled_as_kannada(self) -> None:
        router = LanguageRouter()
        self.assertIsNone(router.normalize_code("auto"))

        # Tulu using Kannada script must remain 'tcy' with honest STT/TTS disabled
        meta, active = router.resolve_turn_language(
            user_text="ತುಳು ಸಹಾಯ ಬೋಡು",
            llm_detected_language="tcy",
            llm_language_uncertain=False,
            explicit_language_override=None,
        )
        self.assertEqual(active, "tcy")
        self.assertEqual(meta.language_name, "Tulu")
        self.assertFalse(meta.stt_supported)
        self.assertFalse(meta.tts_supported)
        self.assertFalse(meta.is_mixed_language)

    def test_02_auto_detect_switches_language_cleanly_while_preserving_conversation_history(self) -> None:
        orch = AgentOrchestrator(
            llm_provider=_MultilingualEchoMockLLM(),
            data_store=build_dev_synthetic_clinic_store(),
        )
        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001"),
            portal="MOTHER",
        )
        conv = "conv-multi-20"

        r_en = orch.handle_turn(
            identity=mother,
            conversation_id=conv,
            user_message="How does the Mother portal track ANC?",
            preferred_language=None,
        )
        r_hi = orch.handle_turn(
            identity=mother,
            conversation_id=conv,
            user_message="मेरा ANC चेकअप जानकारी बताएं",
            preferred_language=None,
        )
        r_ml = orch.handle_turn(
            identity=mother,
            conversation_id=conv,
            user_message="എന്റെ ANC വിവരങ്ങൾ കാണിക്കൂ",
            preferred_language=None,
        )
        r_kn = orch.handle_turn(
            identity=mother,
            conversation_id=conv,
            user_message="ನನ್ನ ANC ಮಾಹಿತಿ ತೋರಿಸಿ",
            preferred_language=None,
        )
        r_tcy = orch.handle_turn(
            identity=mother,
            conversation_id=conv,
            user_message="yank ANC sahaya bodu in tulu",
            preferred_language=None,
        )

        self.assertEqual(r_en.language.active_language, "en")
        self.assertEqual(r_hi.language.active_language, "hi")
        self.assertEqual(r_ml.language.active_language, "ml")
        self.assertEqual(r_kn.language.active_language, "kn")
        self.assertEqual(r_tcy.language.active_language, "tcy")

        # Clinical acronyms/metrics preserved accurately in every language
        for resp in (r_hi, r_ml, r_kn, r_tcy):
            self.assertIn("ANC", resp.reply_text)
            self.assertIn("BP", resp.reply_text)
            assert resp.speech_text is not None
            self.assertIn("120 over 80 mmHg", resp.speech_text)

        session = orch.context_store.get_or_create_session(
            conversation_id=conv,
            actor=mother.actor,
            portal_role=MOTHER_AGENT_CONFIG.portal_name,
        )
        self.assertGreaterEqual(len(session.turns), 10)


if __name__ == "__main__":
    unittest.main()
