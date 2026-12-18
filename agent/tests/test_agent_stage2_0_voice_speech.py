"""Conversational AI 2.0 Sub-stage B: Markdown-to-Speech Normalization & Female Voice Tests."""

from __future__ import annotations

import unittest

from agent.app.core.intent_models import AssistantTurnResponse, LanguageMetadata
from agent.app.providers.text_to_speech.base_provider import (
    SynthesisResult,
    TTSLanguageSupport,
    TextToSpeechProvider,
)
from agent.app.providers.text_to_speech.openai_compatible_tts import (
    OpenAICompatibleTTSConfig,
    create_tts_provider_from_env,
)
from agent.app.voice.speech_normalizer import normalize_for_speech
from agent.app.voice.voice_session_manager import VoiceSessionManager


class _CapturingTTSProvider(TextToSpeechProvider):
    def __init__(self) -> None:
        self.captured_texts: list[str] = []

    def get_language_support(self, language_code: str) -> TTSLanguageSupport:
        return TTSLanguageSupport(
            language_code=language_code,
            tts_supported=True,
            available_voices=("nova",),
            status_note="Mock female neural voice ready",
        )

    def synthesize(
        self, text: str, *, language_code: str, offline: bool = False
    ) -> SynthesisResult:
        self.captured_texts.append(text)
        return SynthesisResult(
            audio_bytes=b"FAKE_MP3_BYTES",
            mime_type="audio/mpeg",
            language_code=language_code,
            voice_id="nova",
        )


class TestStage20VoiceAndSpeechNormalization(unittest.TestCase):
    """Validates clean visual vs spoken separation and female neural TTS defaults."""

    def test_01_markdown_asterisks_headings_and_lists_normalized_cleanly(self) -> None:
        sample = (
            'I found one patient record matching "Nandini Patel":\n\n'
            "### Summary\n"
            "**Patient ID:** P040\n"
            "- **Gestational Age:** 39 weeks (Third Trimester)\n"
            "- **Blood Pressure:** 120/80 mmHg\n"
            "- **Next Visit:** 2026-12-25\n"
            "Verified Read\n"
        )
        spoken = normalize_for_speech(sample, language_code="en")
        self.assertNotIn("*", spoken)
        self.assertNotIn("#", spoken)
        self.assertNotIn("Verified Read", spoken)
        self.assertIn("Summary.", spoken)
        self.assertIn("Patient ID: P040.", spoken)
        self.assertIn("Gestational Age: 39 weeks (Third Trimester).", spoken)
        self.assertIn("120 over 80 mmHg", spoken)
        self.assertIn("2026-12-25", spoken)

    def test_02_code_blocks_urls_and_raw_json_stripped_from_speech(self) -> None:
        sample = (
            "Check [NHM Antenatal Guide](https://nhm.gov.in/anc) or https://example.org/raw.\n"
            "```json\n{\"patient_id\": \"P001\", \"secret\": true}\n```\n"
            "Please confirm your next visit."
        )
        spoken = normalize_for_speech(sample, language_code="en")
        self.assertIn("Check NHM Antenatal Guide or.", spoken.replace(" or .", " or."))
        self.assertNotIn("https://", spoken)
        self.assertNotIn("```", spoken)
        self.assertNotIn("secret", spoken)
        self.assertIn("Please confirm your next visit.", spoken)

    def test_03_long_response_caps_spoken_sentences_honestly(self) -> None:
        long_text = " ".join(f"Sentence number {i} gives maternal guidance." for i in range(1, 15))
        spoken = normalize_for_speech(long_text, language_code="en", max_spoken_sentences=6)
        self.assertNotIn("Sentence number 12", spoken)
        self.assertTrue(spoken.endswith("Full details are shown on your screen."))

    def test_04_assistant_response_auto_populates_clean_speech_text_and_female_tts(self) -> None:
        turn = AssistantTurnResponse(
            conversation_id="conv-v1",
            message_id="MSG-1",
            portal_role="ASHA_WORKER",
            agent_type="asha_assistant",
            status="completed",
            reply_text="**Mother:** P040\n- *Status:* Routine follow-up scheduled.",
            language=LanguageMetadata(
                active_language="en",
                language_name="English",
                detected_input_language="en",
            ),
        )
        self.assertIn("**Mother:**", turn.reply_text)
        self.assertIsNotNone(turn.speech_text)
        assert turn.speech_text is not None
        self.assertNotIn("*", turn.speech_text)
        self.assertIn("Mother: P040.", turn.speech_text)

        capturing = _CapturingTTSProvider()
        mgr = VoiceSessionManager(
            stt_provider=None,  # type: ignore[arg-type]
            tts_provider=capturing,
        )
        res = mgr.synthesize_speech(
            text="### Alert\n- **Reminder:** Take iron tablet daily.",
            language_code="en",
            is_online=True,
        )
        self.assertEqual(res.status, "synthesized")
        self.assertEqual(res.voice_id, "nova")
        self.assertEqual(len(capturing.captured_texts), 1)
        self.assertNotIn("*", capturing.captured_texts[0])
        self.assertNotIn("#", capturing.captured_texts[0])

    def test_05_openai_compatible_tts_defaults_to_female_nova_voice(self) -> None:
        cfg = OpenAICompatibleTTSConfig(
            provider_name="openai",
            base_url="https://api.openai.com/v1",
            model_name="gpt-4o-mini-tts",
        )
        self.assertEqual(cfg.voice_id, "nova")
        provider = create_tts_provider_from_env(
            {
                "MOTHER_TTS_PROVIDER": "openai",
                "MOTHER_TTS_API_KEY": "sk-test-placeholder-key",
            }
        )
        support = provider.get_language_support("en")
        self.assertTrue(support.tts_supported)
        self.assertEqual(support.available_voices, ("nova",))


if __name__ == "__main__":
    unittest.main()
