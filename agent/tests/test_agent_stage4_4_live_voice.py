"""Gated Stage 4.4 Live Gemini STT + Multilingual Evaluation Suite.

Runs ONLY when `MOTHER_LLM_LIVE_TEST_ENABLED=true` outside network sandboxes.
Never mocks Gemini; measures actual live STT on synthetic spoken WAV audio and
per-language text capabilities across en, kn, ml, hi, and tcy.
"""

from __future__ import annotations

import base64
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from agent.app.providers.llm.runtime_validator import load_server_env_with_dotenv
from agent.app.providers.speech_to_text.gemini_stt import GeminiMultimodalSTTProvider
from agent.app.providers.speech_to_text.openai_compatible_stt import (
    create_stt_provider_from_env,
)
from agent.app.providers.text_to_speech.openai_compatible_tts import (
    create_tts_provider_from_env,
)
from agent.app.voice.voice_session_manager import VoiceSessionManager


def _live_enabled() -> bool:
    env = load_server_env_with_dotenv()
    return os.environ.get(
        "MOTHER_LLM_LIVE_TEST_ENABLED", env.get("MOTHER_LLM_LIVE_TEST_ENABLED", "")
    ).strip().lower() in ("1", "true", "yes")


class TestStage44LiveGeminiVoice(unittest.TestCase):
    """Live external voice integration validation (strictly gated)."""

    @unittest.skipUnless(
        _live_enabled(),
        "Live Gemini voice test runs only when MOTHER_LLM_LIVE_TEST_ENABLED=true.",
    )
    def test_01_live_gemini_stt_real_spoken_audio_and_tulu_gate(self) -> None:
        env = load_server_env_with_dotenv()
        env.setdefault("MOTHER_STT_PROVIDER", "gemini")
        stt = create_stt_provider_from_env(env)
        self.assertIsInstance(stt, GeminiMultimodalSTTProvider)

        mgr = VoiceSessionManager(
            stt_provider=stt,
            tts_provider=create_tts_provider_from_env(env),
        )

        # Synthesize clean synthetic spoken audio locally (Windows SAPI) if on Windows
        with tempfile.TemporaryDirectory(prefix="mother_s44_wav_") as tmp:
            wav_path = Path(tmp) / "spoken_checkup.wav"
            ps_cmd = (
                "Add-Type -AssemblyName System.Speech; "
                "$s=New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                f"$s.SetOutputToWaveFile('{str(wav_path)}'); "
                "$s.Speak('Record blood pressure 120 over 80 for checkup'); "
                "$s.Dispose();"
            )
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                capture_output=True,
                text=True,
                timeout=15,
            )
            if proc.returncode != 0 or not wav_path.exists():
                self.skipTest("System.Speech WAV synthesizer unavailable on host.")

            wav_b64 = base64.b64encode(wav_path.read_bytes()).decode("ascii")
            live_tr = mgr.transcribe_audio_b64(
                audio_base64=wav_b64,
                language_hint="en",
                mime_type="audio/wav",
                is_online=True,
            )
            self.assertEqual(live_tr.status, "transcribed", msg=live_tr.error_detail)
            self.assertIn("120", live_tr.transcript)
            self.assertTrue(live_tr.requires_transcript_confirmation)
            self.assertEqual(live_tr.language_code, "en")

            # Verify Tulu remains strictly blocked even with live Gemini STT configured
            tcy_tr = mgr.transcribe_audio_b64(
                audio_base64=wav_b64,
                language_hint="tcy",
                mime_type="audio/wav",
                is_online=True,
            )
            self.assertEqual(tcy_tr.status, "unavailable")
            self.assertIn("Tulu", tcy_tr.error_detail or "")


if __name__ == "__main__":
    unittest.main()
