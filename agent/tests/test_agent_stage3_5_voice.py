"""Stage 3.5 Voice Assistant, STT/TTS Adapters & Clinical Voice Safety test suite."""

from __future__ import annotations

import base64
import unittest

import httpx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from agent.app.main import create_agent_app
from agent.app.providers.speech_to_text.openai_compatible_stt import (
    OpenAICompatibleSTTConfig,
    OpenAICompatibleSTTProvider,
    create_stt_provider_from_env,
)
from agent.app.providers.text_to_speech.openai_compatible_tts import (
    OpenAICompatibleTTSConfig,
    OpenAICompatibleTTSProvider,
    create_tts_provider_from_env,
)
from agent.app.voice.voice_session_manager import VoiceSessionManager
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry


class TestStage35VoiceAndSpeech(unittest.TestCase):
    """Validates Stage 3.5 STT/TTS honesty, Tulu caveats, offline & clinical voice safety."""

    def test_01_unconfigured_defaults_and_offline_rejections(self) -> None:
        stt = create_stt_provider_from_env({})
        tts = create_tts_provider_from_env({})
        for code in ("en", "kn", "ml", "hi", "tcy"):
            self.assertFalse(stt.get_language_support(code).stt_supported)
            self.assertFalse(tts.get_language_support(code).tts_supported)

        mgr = VoiceSessionManager(stt_provider=stt, tts_provider=tts)
        tr = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(b"RIFFdemoaudio").decode("ascii"),
            language_hint="en",
            is_online=False,
        )
        self.assertEqual(tr.status, "unavailable")
        self.assertEqual(tr.transcript, "")

        sy = mgr.synthesize_speech(text="Hello mother", language_code="en", is_online=False)
        self.assertEqual(sy.status, "unavailable")
        self.assertIsNone(sy.audio_base64)

    def test_02_configured_mock_http_stt_tts_and_tulu_unverified_honesty(self) -> None:
        def stt_handler(req: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200,
                json={
                    "text": "Record BP 130/85 for P001",
                    "language": "en",
                    "confidence": 0.65,
                },
            )

        def tts_handler(req: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200,
                content=b"ID3-MOCK-MP3",
                headers={"Content-Type": "audio/mpeg"},
            )

        stt = OpenAICompatibleSTTProvider(
            OpenAICompatibleSTTConfig(
                provider_name="openai",
                base_url="https://api.openai.com/v1",
                model_name="whisper-1",
                api_key=SecretStr("mock-stt-key"),
            ),
            http_client=httpx.Client(transport=httpx.MockTransport(stt_handler)),
        )
        tts = OpenAICompatibleTTSProvider(
            OpenAICompatibleTTSConfig(
                provider_name="openai",
                base_url="https://api.openai.com/v1",
                model_name="gpt-4o-mini-tts",
                api_key=SecretStr("mock-tts-key"),
            ),
            http_client=httpx.Client(transport=httpx.MockTransport(tts_handler)),
        )

        # Tulu remains explicitly unverified even when remote STT/TTS configured
        self.assertFalse(stt.get_language_support("tcy").stt_supported)
        self.assertFalse(tts.get_language_support("tcy").tts_supported)
        for code in ("en", "kn", "ml", "hi"):
            self.assertTrue(stt.get_language_support(code).stt_supported)
            self.assertTrue(tts.get_language_support(code).tts_supported)

        mgr = VoiceSessionManager(stt_provider=stt, tts_provider=tts)
        res = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(b"webm-audio-bytes").decode("ascii"),
            language_hint="en",
            is_online=True,
        )
        self.assertEqual(res.status, "transcribed")
        self.assertTrue(res.requires_transcript_confirmation)
        self.assertIn("Low speech recognition confidence", res.uncertainty_reason or "")

        # Empty/corrupt base64 fails safely
        empty_res = mgr.transcribe_audio_b64(audio_base64="", language_hint="en", is_online=True)
        self.assertEqual(empty_res.status, "unavailable")

        synth = mgr.synthesize_speech(text="Your appointment is Friday.", language_code="en", is_online=True)
        self.assertEqual(synth.status, "synthesized")
        self.assertEqual(base64.b64decode(synth.audio_base64 or ""), b"ID3-MOCK-MP3")

    def test_03_emergency_danger_sign_detection_and_voice_api_auth(self) -> None:
        auth = DevOnlyAuthAdapter(PatientAssignmentRegistry())
        tok = auth.issue_session_token(role="MOTHER", actor_id="P001")["access_token"]
        app = create_agent_app(auth_provider=auth)
        client = TestClient(app)

        caps = client.get("/api/assistant/voice/capabilities").json()
        self.assertFalse(caps["backend_stt_configured"])
        self.assertFalse(caps["offline_voice_supported"])

        unauth = client.post(
            "/api/assistant/voice/transcribe",
            json={"audio_base64": base64.b64encode(b"1234").decode("ascii")},
        )
        self.assertEqual(unauth.status_code, 401)

        tr = client.post(
            "/api/assistant/voice/transcribe",
            headers={"Authorization": f"Bearer {tok}"},
            json={
                "audio_base64": base64.b64encode(b"1234").decode("ascii"),
                "language_hint": "tcy",
                "is_online": True,
            },
        )
        self.assertEqual(tr.status_code, 200)
        self.assertEqual(tr.json()["status"], "unavailable")
        self.assertIn("Tulu", tr.json()["error_detail"])

        # Danger sign inside transcribed speech surfaced immediately via VoiceSessionManager
        def danger_stt(_req: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200,
                json={"text": "I have severe vaginal bleeding", "language": "en", "confidence": 0.92},
            )

        stt_danger = OpenAICompatibleSTTProvider(
            OpenAICompatibleSTTConfig(
                provider_name="openai",
                base_url="https://api.openai.com/v1",
                model_name="whisper-1",
                api_key=SecretStr("mock"),
            ),
            http_client=httpx.Client(transport=httpx.MockTransport(danger_stt)),
        )
        mgr = VoiceSessionManager(stt_provider=stt_danger, tts_provider=create_tts_provider_from_env({}))
        urgent = mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(b"urgent-audio").decode("ascii"),
            language_hint="en",
            is_online=True,
        )
        self.assertTrue(len(urgent.urgent_danger_signs_detected) > 0)


if __name__ == "__main__":
    unittest.main()
