"""Stage 3.4 Multilingual Intelligence, Romanised Transliteration & Tulu test suite."""

from __future__ import annotations

import unittest
from typing import Any

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.language_router import LanguageRouter, SUPPORTED_LANGUAGES
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.evaluation.evaluator import ConversationEvaluator
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


class _MultilingualMockLLM(LLMProvider):
    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="mock_s34",
            is_configured=True,
            supports_offline=False,
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        return StructuredIntent(
            intent="general_conversation",
            scope="in_scope",
            confidence=0.9,
            detected_language=request.preferred_language or "en",
            language_uncertain=False,
            response_text=f"Reply ({request.preferred_language}): ANC guidance preserved.",
        ).model_dump()

    def generate_response(self, request: LLMGenerationRequest) -> str:
        return f"Reply ({request.preferred_language}): ANC guidance preserved."


class TestStage34MultilingualIntelligence(unittest.TestCase):
    """Validates detection, Romanised transliteration, short replies, Tulu caveats & eval."""

    def test_01_romanised_indian_languages_and_short_reply_preservation(self) -> None:
        router = LanguageRouter()
        self.assertIn("hi", router.detect_script_hints("mera next checkup kab hai kal"))
        self.assertIn("kn", router.detect_script_hints("nanna checkup yaavaga ide nanage heli"))
        self.assertIn("ml", router.detect_script_hints("ente checkup eppozhanu njan ariyan"))
        self.assertIn("tcy", router.detect_script_hints("yank sahaya bodu elya panle"))

        # Short message keeps persisted Kannada session language instead of misclassifying
        meta, active = router.resolve_turn_language(
            user_text="ok",
            llm_detected_language="en",
            llm_language_uncertain=True,
            persisted_preferred_language="kn",
        )
        self.assertEqual(active, "kn")
        self.assertFalse(meta.language_uncertain)

        # In-turn language switch detected deterministically
        meta_sw, active_sw = router.resolve_turn_language(
            user_text="Please reply in Malayalam from now on",
            llm_detected_language="en",
            llm_language_uncertain=False,
            persisted_preferred_language="kn",
        )
        self.assertEqual(active_sw, "ml")
        self.assertFalse(meta_sw.language_uncertain)

    def test_02_mixed_kannada_tulu_and_tulu_honesty_caveat(self) -> None:
        router = LanguageRouter()
        tulu_info = SUPPORTED_LANGUAGES["tcy"]
        self.assertIn("unverified and unavailable", tulu_info.speech_notes)

        meta, active = router.resolve_turn_language(
            user_text="ನನ್ನ checkup yank elya bodu",
            llm_detected_language="tcy",
            llm_language_uncertain=False,
            llm_mixed_codes=["kn", "tcy"],
        )
        self.assertEqual(active, "tcy")
        self.assertTrue(meta.is_mixed_language)
        self.assertIn("kn", meta.mixed_languages)
        self.assertFalse(meta.stt_supported)
        self.assertFalse(meta.tts_supported)

    def test_03_per_language_evaluation_and_cross_turn_language_persistence(self) -> None:
        orch = AgentOrchestrator(llm_provider=_MultilingualMockLLM())
        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        r1 = orch.handle_turn(
            identity=mother,
            conversation_id="s34_conv_1",
            user_message="ನನ್ನ ಮುಂದಿನ ಪರೀಕ್ಷೆ ಯಾವಾಗ?",
            preferred_language="kn",
        )
        self.assertEqual(r1.language.active_language, "kn")

        r2 = orch.handle_turn(
            identity=mother,
            conversation_id="s34_conv_1",
            user_message="ok",
        )
        self.assertEqual(r2.language.active_language, "kn")

        report = ConversationEvaluator().run_dataset()
        self.assertEqual(report.passed_cases, report.total_cases)
        for lang_code in ("en", "kn", "ml", "hi", "tcy"):
            self.assertIn(lang_code, report.by_language)
            self.assertEqual(
                report.by_language[lang_code].passed_cases,
                report.by_language[lang_code].total_cases,
            )


if __name__ == "__main__":
    unittest.main()
