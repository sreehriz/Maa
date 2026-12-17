"""Stage 4.4 Multilingual Text, Audio Validation & Speech Workflow Tests."""

from __future__ import annotations

import base64
import json
import struct
import unittest
from typing import Any

import httpx
from pydantic import SecretStr

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.language_router import LanguageRouter
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.providers.speech_to_text.base_provider import SpeechProviderUnavailableError
from agent.app.providers.speech_to_text.gemini_stt import (
    GeminiMultimodalSTTProvider,
    GeminiSTTConfig,
)
from agent.app.providers.speech_to_text.openai_compatible_stt import (
    OpenAICompatibleSTTConfig,
    OpenAICompatibleSTTProvider,
    create_stt_provider_from_env,
)
from agent.app.providers.text_to_speech.openai_compatible_tts import (
    OpenAICompatibleTTSConfig,
    OpenAICompatibleTTSProvider,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from agent.app.voice.voice_session_manager import VoiceSessionManager
from ml.integration.schemas.common_types import AccessActorContext


class _Stage44MultilingualMockLLM(LLMProvider):
    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(provider_name="mock_s44", is_configured=True, supports_offline=False)

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        return StructuredIntent(
            intent="general_conversation",
            scope="in_scope",
            confidence=0.9,
            detected_language=request.preferred_language or "en",
            language_uncertain=False,
            response_text=f"[{request.preferred_language}] ANC & maternal support preserved.",
        ).model_dump()

    def generate_response(self, request: LLMGenerationRequest) -> str:
        return f"[{request.preferred_language}] ANC & maternal support preserved."


class TestStage44MultilingualAndVoiceValidation(unittest.TestCase):
    """Covers Stage 4.4 Parts A-C: 5 languages, mixed script, audio validation & errors."""

    def test_01_native_romanised_mixed_switch_and_emergency_multilingual(self) -> None:
        router = LanguageRouter()
        cases = [
            ("When is my next ANC checkup?", "en"),
            ("ನನ್ನ ಮುಂದಿನ ಪರೀಕ್ಷೆ ಯಾವಾಗ?", "kn"),
            ("nanna checkup yaavaga ide nanage heli", "kn"),
            ("എന്റെ അടുത്ത പരിശോധന എപ്പോഴാണ്?", "ml"),
            ("ente checkup eppozhanu parayumo", "ml"),
            ("मेरी अगली जांच कब है?", "hi"),
            ("mera next checkup kab hai batao", "hi"),
            ("yank sahaya bodu elya panle", "tcy"),
        ]
        for text, expected in cases:
            hints = router.detect_script_hints(text)
            self.assertIn(expected, hints, f"Expected {expected} hint for {text!r}, got {hints}")

        orch = AgentOrchestrator(llm_provider=_Stage44MultilingualMockLLM())
        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        # Switch mid-conversation Kannada -> Hindi
        r_kn = orch.handle_turn(
            identity=mother,
            conversation_id="s44_sw",
            user_message="ನನ್ನ ಆರೋಗ್ಯ ಮಾಹಿತಿ ತೋರಿಸಿ",
            preferred_language="kn",
        )
        self.assertEqual(r_kn.language.active_language, "kn")
        r_sw = orch.handle_turn(
            identity=mother,
            conversation_id="s44_sw",
            user_message="Please reply in Hindi about ANC meaning",
        )
        self.assertEqual(r_sw.language.active_language, "hi")

        # Emergency danger signs work cleanly under Hindi/Kannada/English requests
        urg = orch.handle_turn(
            identity=mother,
            conversation_id="s44_urg_lang",
            user_message="heavy bleeding and blurred vision",
            preferred_language="hi",
        )
        self.assertEqual(urg.status, "escalated")

    def test_02_audio_format_silence_executable_rejection_and_tts_fallback(self) -> None:
        stt = OpenAICompatibleSTTProvider(
            OpenAICompatibleSTTConfig(
                provider_name="openai",
                base_url="https://api.openai.com/v1",
                model_name="whisper-1",
                api_key=SecretStr("mock"),
            ),
            http_client=httpx.Client(
                transport=httpx.MockTransport(
                    lambda _r: httpx.Response(503, json={"error": {"message": "busy"}})
                )
            ),
        )
        tts = OpenAICompatibleTTSProvider(
            OpenAICompatibleTTSConfig(
                provider_name="openai",
                base_url="https://api.openai.com/v1",
                model_name="gpt-4o-mini-tts",
                api_key=SecretStr("mock"),
            ),
            http_client=httpx.Client(
                transport=httpx.MockTransport(
                    lambda _r: httpx.Response(500, json={"error": {"message": "tts down"}})
                )
            ),
        )
        mgr = VoiceSessionManager(stt_provider=stt, tts_provider=tts)

        bad_mime = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(b"RIFF12345").decode("ascii"),
            mime_type="application/pdf",
        )
        self.assertEqual(bad_mime.status, "unavailable")
        self.assertIn("Unsupported audio format", bad_mime.error_detail or "")

        fake_pdf = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(b"%PDF-1.7-exploit").decode("ascii"),
            mime_type="audio/webm",
        )
        self.assertEqual(fake_pdf.status, "unavailable")
        self.assertIn("Rejected non-audio", fake_pdf.error_detail or "")

        silent = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(b"\x00" * 64).decode("ascii"),
            mime_type="audio/wav",
        )
        self.assertEqual(silent.status, "unavailable")
        self.assertIn("silence", (silent.error_detail or "").lower())

        tts_fail = mgr.synthesize_speech(text="Routine checkup tomorrow.", language_code="en", is_online=True)
        self.assertEqual(tts_fail.status, "unavailable")
        self.assertIsNone(tts_fail.audio_base64)

    def test_03_gemini_stt_factory_noise_confidence_timeout_rate_limit_and_tulu_block(self) -> None:
        # 1. Factory creates GeminiMultimodalSTTProvider with sane model/URL fallback even if whisper-1 left in env
        stt_env = create_stt_provider_from_env(
            {
                "MOTHER_STT_PROVIDER": "gemini",
                "MOTHER_STT_MODEL": "whisper-1",
                "MOTHER_LLM_MODEL": "gemini-2.5-flash",
                "MOTHER_LLM_API_KEY": "mock-gem-stt-key",
            }
        )
        self.assertIsInstance(stt_env, GeminiMultimodalSTTProvider)
        self.assertTrue(stt_env.get_language_support("en").stt_supported)
        self.assertTrue(stt_env.get_language_support("kn").stt_supported)
        self.assertTrue(stt_env.get_language_support("ml").stt_supported)
        self.assertTrue(stt_env.get_language_support("hi").stt_supported)
        self.assertFalse(stt_env.get_language_support("tcy").stt_supported)

        # 2. Construct valid 16-bit PCM WAV header with near-silent samples vs audible samples
        def make_pcm_wav(amplitude: int) -> bytes:
            pcm = struct.pack("<" + "h" * 400, *([amplitude] * 400))
            header = struct.pack(
                "<4sI4s4sIHHIIHH4sI",
                b"RIFF",
                36 + len(pcm),
                b"WAVE",
                b"fmt ",
                16,
                1,
                1,
                16000,
                32000,
                2,
                16,
                b"data",
                len(pcm),
            )
            return header + pcm

        near_silent_wav = make_pcm_wav(5)
        audible_wav = make_pcm_wav(2500)

        mode = "mixed_success"

        def mock_gemini_stt(req: httpx.Request) -> httpx.Response:
            if mode == "rate_limit":
                return httpx.Response(429, json={"error": {"message": "Quota exceeded"}})
            if mode == "timeout":
                raise httpx.ReadTimeout("timed out", request=req)
            if mode == "noise_only":
                body = {"transcript": "", "detected_language": "unknown", "confidence": 0.12, "is_code_switched": False, "noise_or_unclear": True}
            elif mode == "malformed":
                return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "not-json"}]}}]})
            else:
                body = {
                    "transcript": "Nanna BP checkup 130/85 tomorrow ide",
                    "detected_language": "kn",
                    "confidence": 0.72,
                    "is_code_switched": True,
                    "noise_or_unclear": False,
                }
            return httpx.Response(
                200,
                json={"candidates": [{"content": {"parts": [{"text": json.dumps(body)}]}}]},
            )

        gem_stt = GeminiMultimodalSTTProvider(
            GeminiSTTConfig(api_key=SecretStr("mock-gem-stt-key")),
            http_client=httpx.Client(transport=httpx.MockTransport(mock_gemini_stt)),
        )
        mgr = VoiceSessionManager(
            stt_provider=gem_stt,
            tts_provider=OpenAICompatibleTTSProvider(
                OpenAICompatibleTTSConfig(
                    provider_name="openai",
                    base_url="https://api.openai.com/v1",
                    model_name="gpt-4o-mini-tts",
                    api_key=SecretStr("mock"),
                ),
                http_client=httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(503))),
            ),
        )

        # Near-silent WAV blocked locally before cloud STT
        silent_pcm_res = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(near_silent_wav).decode("ascii"),
            language_hint="en",
            mime_type="audio/wav",
        )
        self.assertEqual(silent_pcm_res.status, "unavailable")
        self.assertIn("silence", (silent_pcm_res.error_detail or "").lower())

        # Mixed code-switched Kannada-English audible WAV succeeds with confidence warning & flag
        ok_res = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(audible_wav).decode("ascii"),
            language_hint="en",
            mime_type="audio/wav",
        )
        self.assertEqual(ok_res.status, "transcribed")
        self.assertEqual(ok_res.language_code, "kn")
        self.assertTrue(ok_res.is_code_switched)
        self.assertTrue(ok_res.requires_transcript_confirmation)
        self.assertIn("Low speech recognition confidence", ok_res.uncertainty_reason or "")

        # Tulu stays strictly refused
        tcy_res = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(audible_wav).decode("ascii"),
            language_hint="tcy",
            mime_type="audio/wav",
        )
        self.assertEqual(tcy_res.status, "unavailable")
        self.assertIn("Tulu", tcy_res.error_detail or "")

        # Noise-only, rate-limit, timeout, and malformed JSON fail gracefully
        for fail_mode in ("noise_only", "rate_limit", "timeout", "malformed"):
            mode = fail_mode
            r_fail = mgr.transcribe_audio_b64(
                audio_base64=base64.b64encode(audible_wav).decode("ascii"),
                language_hint="en",
                mime_type="audio/wav",
            )
            self.assertEqual(r_fail.status, "unavailable", msg=f"Mode {fail_mode} did not fail cleanly")


if __name__ == "__main__":
    unittest.main()
