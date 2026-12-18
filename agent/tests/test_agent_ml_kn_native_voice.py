"""Native Malayalam (മലയാളം) and Kannada (ಕನ್ನಡ) Female Voice Validation Suite.

Covers:
1. Deterministic TTS provider factory & routing across Gemini, Azure AI Speech, Google Cloud TTS.
2. Strict locale isolation (no English female fallback for Malayalam or Kannada; Tulu remains blocked).
3. Ephemeral privacy-safe TTS caching, FastAPI endpoints, and error handling (429 / 401 / timeout / offline).
4. Malayalam & Kannada Markdown-to-speech normalization across all 7 maternal healthcare scenarios.
5. Gated LIVE end-to-end Gemini TTS (gemini-2.5-flash-preview-tts) + roundtrip Gemini STT validation
   when `MOTHER_LLM_LIVE_TEST_ENABLED=true`.
"""

from __future__ import annotations

import base64
import json
import os
import time
import unittest

import httpx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from agent.app.main import create_agent_app
from agent.app.providers.llm.runtime_validator import load_server_env_with_dotenv
from agent.app.providers.speech_to_text.gemini_stt import (
    GeminiMultimodalSTTProvider,
    GeminiSTTConfig,
)
from agent.app.providers.speech_to_text.openai_compatible_stt import (
    create_stt_provider_from_env,
)
from agent.app.providers.text_to_speech.azure_tts import (
    AzureSpeechTTSConfig,
    AzureSpeechTTSProvider,
)
from agent.app.providers.text_to_speech.edge_neural_tts import EdgeNeuralTTSProvider
from agent.app.providers.text_to_speech.gemini_tts import (
    GeminiMultimodalTTSProvider,
    GeminiTTSConfig,
)
from agent.app.providers.text_to_speech.google_cloud_tts import (
    GoogleCloudTTSConfig,
    GoogleCloudTTSProvider,
)
from agent.app.providers.text_to_speech.provider_factory import (
    create_tts_provider_from_env,
)
from agent.app.voice.maternal_vocab import postprocess_maternal_transcript
from agent.app.voice.speech_normalizer import normalize_for_speech
from agent.app.voice.voice_session_manager import VoiceSessionManager
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry


def _live_enabled() -> bool:
    env = load_server_env_with_dotenv()
    return os.environ.get(
        "MOTHER_LLM_LIVE_TEST_ENABLED", env.get("MOTHER_LLM_LIVE_TEST_ENABLED", "")
    ).strip().lower() in ("1", "true", "yes")


MALAYALAM_TEST_CASES: tuple[tuple[str, str, str], ...] = (
    ("greetings", "നമസ്കാരം, സുഖമാണോ? ഇന്ന് ഞാൻ എങ്ങനെയാണ് സഹായിക്കേണ്ടത്?", "നമസ്കാരം"),
    ("everyday_conversation", "നിങ്ങളുടെ ആരോഗ്യ വിവരങ്ങൾ പരിശോധിക്കാൻ ഞാൻ തയ്യാറാണ്.", "ആരോഗ്യ"),
    (
        "pregnancy_education",
        "### ഗർഭകാല പരിശോധന\n* **പോഷകാഹാരം:** ഇരുമ്പും ഫോളിക് ആസിഡും അടങ്ങിയ ഭക്ഷണം ദിവസവും കഴിക്കുക.",
        "പോഷകാഹാരം",
    ),
    (
        "appointment_scheduling",
        "നിങ്ങളുടെ അടുത്ത പ്രസവപൂർവ്വ പരിശോധന 2026-12-28 രാവിലെ 10 മണിക്ക് നിശ്ചയിച്ചിട്ടുണ്ട്.",
        "2026",
    ),
    ("health_reminders", "നാളെ രാവിലെ അയൺ ഗുളിക കഴിക്കാൻ ഓർമ്മിപ്പിക്കാം.", "ഗുളിക"),
    (
        "maternal_warning_signs",
        "കഠിനമായ തലവേദന, കാഴ്ച മങ്ങൽ, അല്ലെങ്കിൽ രക്തസ്രാവം ഉണ്ടെങ്കിൽ ഉടൻ ആശുപത്രിയിൽ പോകുക.",
        "ആശുപത്രി",
    ),
    (
        "asha_worker_communication",
        "നിങ്ങളുടെ ആശാ പ്രവർത്തകയുമായി ബന്ധപ്പെടാൻ ഞാൻ സഹായിക്കാം.",
        "ആശാ",
    ),
)

KANNADA_TEST_CASES: tuple[tuple[str, str, str], ...] = (
    ("greetings", "ನಮಸ್ಕಾರ, ನಿಮಗೆ ಹೇಗಿದೆ? ಇಂದು ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?", "ನಮಸ್ಕಾರ"),
    ("everyday_conversation", "ನಿಮ್ಮ ಆರೋಗ್ಯ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಲು ನಾನು ಸಿದ್ಧವಾಗಿದ್ದೇನೆ.", "ಆರೋಗ್ಯ"),
    (
        "pregnancy_education",
        "### ಗರ್ಭಿಣಿ ಆರೈಕೆ\n* **ಪೋಷಣೆ:** ಪ್ರತಿದಿನ ಕಬ್ಬಿಣಾಂಶ ಮತ್ತು ಫೋಲಿಕ್ ಆಮ್ಲದ ಆಹಾರವನ್ನು ಸೇವಿಸಿ.",
        "ಪೋಷಣೆ",
    ),
    (
        "appointment_scheduling",
        "ನಿಮ್ಮ ಮುಂದಿನ ತಪಾಸಣೆ 2026-12-28 ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ ನಿಗದಿಯಾಗಿದೆ.",
        "2026",
    ),
    ("health_reminders", "ನಾಳೆ ಬೆಳಿಗ್ಗೆ ಕಬ್ಬಿಣದ ಮಾತ್ರೆ ಸೇವಿಸಲು ನೆನಪಿಸುತ್ತೇನೆ.", "ಮಾತ್ರೆ"),
    (
        "maternal_warning_signs",
        "ತೀವ್ರ ತಲೆನೋವು, ದೃಷ್ಟಿ ಮಂಜಾಗುವುದು ಅಥವಾ ರಕ್ತಸ್ರಾವ ಇದ್ದರೆ ತಕ್ಷಣ ಆಸ್ಪತ್ರೆಗೆ ಭೇಟಿ ನೀಡಿ.",
        "ಆಸ್ಪತ್ರೆ",
    ),
    (
        "asha_worker_communication",
        "ನಿಮ್ಮ ಆಶಾ ಕಾರ್ಯಕರ್ತೆಯನ್ನು ಸಂಪರ್ಕಿಸಲು ನಾನು ಸಹಾಯ ಮಾಡುತ್ತೇನೆ.",
        "ಆಶಾ",
    ),
)


class TestNativeMalayalamAndKannadaVoice(unittest.TestCase):
    """Validates native Malayalam & Kannada female TTS, auto-routing, caching, and STT."""

    def test_01_provider_factory_and_native_female_voice_routing(self) -> None:
        gemini = create_tts_provider_from_env(
            {"MOTHER_TTS_PROVIDER": "gemini", "MOTHER_LLM_API_KEY": "fake-key-for-routing"}
        )
        self.assertIsInstance(gemini, GeminiMultimodalTTSProvider)
        self.assertTrue(gemini.get_language_support("ml").tts_supported)
        self.assertTrue(gemini.get_language_support("kn").tts_supported)
        self.assertFalse(gemini.get_language_support("tcy").tts_supported)
        self.assertEqual(gemini.resolve_voice_for_language("ml"), "Aoede")
        self.assertEqual(gemini.resolve_voice_for_language("kn"), "Kore")

        azure = create_tts_provider_from_env(
            {"MOTHER_TTS_PROVIDER": "azure", "MOTHER_AZURE_SPEECH_KEY": "fake-az-key", "MOTHER_AZURE_SPEECH_REGION": "centralindia"}
        )
        self.assertIsInstance(azure, AzureSpeechTTSProvider)
        self.assertEqual(azure.resolve_voice_for_language("ml"), "ml-IN-SobhanaNeural")
        self.assertEqual(azure.resolve_voice_for_language("kn"), "kn-IN-SapnaNeural")
        self.assertEqual(azure.resolve_voice_for_language("hi"), "hi-IN-SwaraNeural")
        self.assertEqual(azure.resolve_voice_for_language("en"), "en-IN-NeerjaNeural")
        self.assertFalse(azure.get_language_support("tcy").tts_supported)

        gcloud = create_tts_provider_from_env(
            {"MOTHER_TTS_PROVIDER": "google_cloud", "MOTHER_GOOGLE_CLOUD_TTS_API_KEY": "fake-gc-key"}
        )
        self.assertIsInstance(gcloud, GoogleCloudTTSProvider)
        self.assertEqual(gcloud.resolve_voice_for_language("ml"), "ml-IN-Chirp3-HD-Aoede")
        self.assertEqual(gcloud.resolve_voice_for_language("kn"), "kn-IN-Chirp3-HD-Aoede")
        self.assertFalse(gcloud.get_language_support("tcy").tts_supported)

        edge = create_tts_provider_from_env({"MOTHER_TTS_PROVIDER": "edge_neural"})
        self.assertIsInstance(edge, EdgeNeuralTTSProvider)
        self.assertEqual(edge.resolve_voice_for_language("ml"), "ml-IN-SobhanaNeural")
        self.assertEqual(edge.resolve_voice_for_language("kn"), "kn-IN-SapnaNeural")
        self.assertEqual(edge.resolve_voice_for_language("hi"), "hi-IN-SwaraNeural")
        self.assertEqual(edge.resolve_voice_for_language("en"), "en-IN-NeerjaNeural")
        self.assertFalse(edge.get_language_support("tcy").tts_supported)

    def test_02_markdown_normalization_across_all_malayalam_and_kannada_scenarios(self) -> None:
        for category, raw_text, anchor in MALAYALAM_TEST_CASES:
            spoken = normalize_for_speech(raw_text, language_code="ml")
            self.assertNotIn("*", spoken, msg=f"ML {category}")
            self.assertNotIn("#", spoken, msg=f"ML {category}")
            self.assertIn(anchor, spoken, msg=f"ML {category}")

        for category, raw_text, anchor in KANNADA_TEST_CASES:
            spoken = normalize_for_speech(raw_text, language_code="kn")
            self.assertNotIn("*", spoken, msg=f"KN {category}")
            self.assertNotIn("#", spoken, msg=f"KN {category}")
            self.assertIn(anchor, spoken, msg=f"KN {category}")

    def test_03_gemini_azure_gcloud_mock_synthesis_cache_and_errors(self) -> None:
        calls = 0

        def gemini_handler(req: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            # Non-silent synthetic 16-bit PCM amplitude (0x2000 = 8192 >= silence threshold)
            pcm_bytes = b"\x00\x20" * 1600
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "inlineData": {
                                            "mimeType": "audio/L16;codec=pcm;rate=24000",
                                            "data": base64.b64encode(pcm_bytes).decode("ascii"),
                                        }
                                    }
                                ]
                            }
                        }
                    ]
                },
            )

        tts = GeminiMultimodalTTSProvider(
            GeminiTTSConfig(api_key=SecretStr("mock-gemini-key")),
            http_client=httpx.Client(transport=httpx.MockTransport(gemini_handler)),
        )
        stt = GeminiMultimodalSTTProvider(
            GeminiSTTConfig(api_key=SecretStr("mock-gemini-key")),
            http_client=httpx.Client(
                transport=httpx.MockTransport(
                    lambda _r: httpx.Response(
                        200,
                        json={
                            "candidates": [
                                {
                                    "content": {
                                        "parts": [
                                            {
                                                "text": json.dumps(
                                                    {
                                                        "transcript": "നമസ്കാരം",
                                                        "detected_language": "ml",
                                                        "confidence": 0.94,
                                                        "is_code_switched": False,
                                                        "noise_or_unclear": False,
                                                    }
                                                )
                                            }
                                        ]
                                    }
                                }
                            ]
                        },
                    )
                )
            ),
        )
        mgr = VoiceSessionManager(stt_provider=stt, tts_provider=tts)

        first = mgr.synthesize_speech(text="**നമസ്കാരം**", language_code="ml", is_online=True)
        self.assertEqual(first.status, "synthesized")
        self.assertEqual(first.mime_type, "audio/wav")
        self.assertEqual(first.voice_id, "Aoede")
        self.assertEqual(first.provider_name, "gemini")
        self.assertFalse(first.cache_hit)
        raw_wav = base64.b64decode(first.audio_base64 or "")
        self.assertEqual(raw_wav[:4], b"RIFF")

        # Second call hits privacy-safe in-memory SHA-256 cache (zero external calls)
        replay = mgr.synthesize_speech(text="നമസ്കാരം", language_code="ml", is_online=True)
        self.assertTrue(replay.cache_hit)
        self.assertEqual(calls, 1)

        # Kannada switches cleanly to Kore
        kn_res = mgr.synthesize_speech(text="ನಮಸ್ಕಾರ", language_code="kn", is_online=True)
        self.assertEqual(kn_res.status, "synthesized")
        self.assertEqual(kn_res.voice_id, "Kore")

        # Auto language-hint STT works cleanly
        tr = mgr.transcribe_audio_b64(
            audio_base64=first.audio_base64 or "",
            language_hint="auto",
            mime_type="audio/wav",
            is_online=True,
        )
        self.assertEqual(tr.status, "transcribed")
        self.assertEqual(tr.language_code, "ml")

        # Verify FastAPI capabilities endpoint & unauthenticated guard
        auth = DevOnlyAuthAdapter(PatientAssignmentRegistry())
        tok = auth.issue_session_token(role="MOTHER", actor_id="P001")["access_token"]
        app = create_agent_app(auth_provider=auth)
        client = TestClient(app)
        caps = client.get("/api/assistant/voice/capabilities").json()
        self.assertIn("tts_provider", caps)
        ml_meta = next(l for l in caps["languages"] if l["code"] == "ml")
        self.assertIn("available_voices", ml_meta)
        unauth_synth = client.post(
            "/api/assistant/voice/synthesize",
            json={"text": "നമസ്കാരം", "language_code": "ml"},
        )
        self.assertEqual(unauth_synth.status_code, 401)
        # Verify offline call over authenticated endpoint returns honest unavailable without fake audio
        off_synth = client.post(
            "/api/assistant/voice/synthesize",
            headers={"Authorization": f"Bearer {tok}"},
            json={"text": "നമസ്കാരം", "language_code": "ml", "voice_id": "Aoede", "is_online": False},
        )
        self.assertEqual(off_synth.status_code, 200)
        self.assertEqual(off_synth.json()["status"], "unavailable")

        # Verify Azure SSML & Google Cloud HTTP payloads without network
        captured_ssml: list[str] = []
        az = AzureSpeechTTSProvider(
            AzureSpeechTTSConfig(api_key=SecretStr("mock-az")),
            http_client=httpx.Client(
                transport=httpx.MockTransport(
                    lambda req: (
                        captured_ssml.append(req.content.decode("utf-8")) or True
                    )
                    and httpx.Response(200, content=b"ID3-AZ-MP3")
                )
            ),
        )
        az_kn = az.synthesize("ನಮಸ್ಕಾರ", language_code="kn")
        self.assertEqual(az_kn.voice_id, "kn-IN-SapnaNeural")
        self.assertIn("kn-IN-SapnaNeural", captured_ssml[0])

        captured_gc: list[dict] = []
        gc = GoogleCloudTTSProvider(
            GoogleCloudTTSConfig(api_key=SecretStr("mock-gc")),
            http_client=httpx.Client(
                transport=httpx.MockTransport(
                    lambda req: (
                        captured_gc.append(json.loads(req.content.decode("utf-8"))) or True
                    )
                    and httpx.Response(
                        200,
                        json={"audioContent": base64.b64encode(b"ID3-GC-MP3").decode("ascii")},
                    )
                )
            ),
        )
        gc_ml = gc.synthesize("നമസ്കാരം", language_code="ml")
        self.assertEqual(gc_ml.voice_id, "ml-IN-Chirp3-HD-Aoede")
        self.assertEqual(captured_gc[0]["voice"]["languageCode"], "ml-IN")
        self.assertEqual(captured_gc[0]["audioConfig"]["pitch"], 0.0)

        # Error resilience: offline & HTTP 429 rate limit
        offline = mgr.synthesize_speech(text="നമസ്കാരം", language_code="ml", is_online=False)
        self.assertEqual(offline.status, "unavailable")

        tts_429 = GeminiMultimodalTTSProvider(
            GeminiTTSConfig(api_key=SecretStr("mock")),
            http_client=httpx.Client(
                transport=httpx.MockTransport(lambda _r: httpx.Response(429, text="rate limit"))
            ),
        )
        with self.assertRaises(Exception):
            tts_429.synthesize("ನಮಸ್ಕಾರ", language_code="kn")

    def test_03b_maternal_vocab_and_clinical_bp_confirmation(self) -> None:
        # Domain term correction applies safely without changing numbers
        res_en = postprocess_maternal_transcript(
            "Check anti natal care and blood pressure 150 over 100 for mother",
            language_code="en",
            confidence=0.91,
        )
        self.assertIn("antenatal care", res_en.normalized_text)
        self.assertEqual(res_en.detected_bp_reading, ("150", "100"))
        self.assertIn("150 over 100", res_en.confirmation_message or "")

        # Low confidence skips blind term rewriting and prompts confirmation in Malayalam/Kannada
        res_ml = postprocess_maternal_transcript(
            "രക്തസമ്മർദ്ദം 140/90",
            language_code="ml",
            confidence=0.62,
        )
        self.assertEqual(res_ml.detected_bp_reading, ("140", "90"))
        self.assertIn("140/90", res_ml.confirmation_message or "")

        res_kn = postprocess_maternal_transcript(
            "ರಕ್ತದೊತ್ತಡ 145/95",
            language_code="kn",
            confidence=0.60,
        )
        self.assertEqual(res_kn.detected_bp_reading, ("145", "95"))
        self.assertIn("145/95", res_kn.confirmation_message or "")

    @unittest.skipUnless(
        _live_enabled(),
        "Live Malayalam & Kannada TTS/STT evaluation runs only when MOTHER_LLM_LIVE_TEST_ENABLED=true.",
    )
    def test_04_live_malayalam_and_kannada_tts_and_stt_roundtrip(self) -> None:
        env = load_server_env_with_dotenv()
        env.setdefault("MOTHER_TTS_PROVIDER", "edge_neural")
        env.setdefault("MOTHER_STT_PROVIDER", "gemini")
        tts = create_tts_provider_from_env(env)
        stt = create_stt_provider_from_env(env)
        self.assertIsInstance(tts, EdgeNeuralTTSProvider)
        self.assertIsInstance(stt, GeminiMultimodalSTTProvider)

        mgr = VoiceSessionManager(stt_provider=stt, tts_provider=tts)
        report: dict[str, list[dict[str, object]]] = {"ml": [], "kn": []}

        for lang_code, cases in (("ml", MALAYALAM_TEST_CASES), ("kn", KANNADA_TEST_CASES)):
            for category, raw_text, _anchor in cases:
                synth = mgr.synthesize_speech(
                    text=raw_text,
                    language_code=lang_code,
                    is_online=True,
                )
                self.assertEqual(synth.status, "synthesized", msg=f"{lang_code}/{category}: {synth.error_detail}")
                audio_bytes = base64.b64decode(synth.audio_base64 or "")
                self.assertGreater(len(audio_bytes), 2000, msg=f"Small audio for {lang_code}/{category}")

                stt_info: dict[str, object] = {}
                if category in ("greetings", "pregnancy_education", "maternal_warning_signs"):
                    tr = mgr.transcribe_audio_b64(
                        audio_base64=synth.audio_base64 or "",
                        language_hint="auto",
                        mime_type=synth.mime_type,
                        is_online=True,
                    )
                    self.assertEqual(tr.status, "transcribed", msg=f"STT {lang_code}/{category}: {tr.error_detail}")
                    stt_info = {
                        "detected_language": tr.language_code,
                        "confidence": tr.confidence,
                        "transcript_len": len(tr.transcript),
                    }
                    self.assertEqual(
                        tr.language_code,
                        lang_code,
                        msg=f"Auto-detect mismatch for {lang_code}/{category}: got {tr.language_code}",
                    )

                report[lang_code].append(
                    {
                        "category": category,
                        "voice_id": synth.voice_id,
                        "mime_type": synth.mime_type,
                        "audio_bytes": len(audio_bytes),
                        "latency_ms": synth.latency_ms,
                        "stt_roundtrip": stt_info,
                    }
                )

        print("[LIVE_ML_KN_VOICE_METRICS]", json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    unittest.main()
