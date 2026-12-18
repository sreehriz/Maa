# MOTHER — Kannada (ಕನ್ನಡ) STT & TTS Validation Report

**Date:** 2026-12-18
**Selected TTS Provider / Voice:** `EdgeNeuralTTSProvider` — `kn-IN-SapnaNeural` (`audio/mpeg`)
**Selected STT Provider / Model:** `GeminiMultimodalSTTProvider` — `gemini-2.5-flash` (with Unicode script consistency checks & maternal domain prompt)

---

## 1. Automated & Live Verification Results

Verified in `agent/tests/test_agent_ml_kn_native_voice.py` with `MOTHER_LLM_LIVE_TEST_ENABLED=true` (`task-4761`) and `scripts/benchmark-realtime-voice.py`:

| Scenario Category | Voice ID | Mime Type | Audio Size (bytes) | Live TTS Latency (ms) | Live Auto-Detect STT |
| --- | --- | --- | --- | --- | --- |
| `greetings` | `kn-IN-SapnaNeural` | `audio/mpeg` | 34,848 | 981 | `detected=kn`, `confidence=1.0`, `len=49` |
| `everyday_conversation` | `kn-IN-SapnaNeural` | `audio/mpeg` | 28,512 | 985 | — |
| `pregnancy_education` | `kn-IN-SapnaNeural` | `audio/mpeg` | 48,384 | 956 | `detected=kn`, `confidence=0.95`, `len=76` |
| `appointment_scheduling` | `kn-IN-SapnaNeural` | `audio/mpeg` | 47,088 | 975 | — |
| `health_reminders` | `kn-IN-SapnaNeural` | `audio/mpeg` | 26,208 | 848 | — |
| `maternal_warning_signs` | `kn-IN-SapnaNeural` | `audio/mpeg` | 38,736 | 877 | `detected=kn`, `confidence=1.0`, `len=84` |
| `asha_worker_communication` | `kn-IN-SapnaNeural` | `audio/mpeg` | 30,672 | 833 | — |

Direct benchmark checks (`scripts/benchmark-realtime-voice.py`):
- Prompt `"ಮುಂದಿನ ತಪಾಸಣೆ ಯಾವಾಗ?"` -> Edge TTS `1226.7 ms` | Gemini STT `1568.4 ms` | Confidence `1.0` | Exact transcript match: `"ಮುಂದಿನ ತಪಾಸಣೆ ಯಾವಾಗ?"`
- Streaming Kannada ASHA turn `"ನನ್ನ ತಾಯಂದಿರ ಪಟ್ಟಿಯನ್ನು ತೋರಿಸಿ"`: TTFT `1989.5 ms`, TTFA `4569.1 ms`, executed `search_assigned_mothers`.

## 2. Observed Edge Case & Remediation

- During initial `language_hint="auto"` testing of `kn/maternal_warning_signs`, Gemini returned `detected_language="en"` because of the English prompt text (and once mixed Telugu glyphs into a similar phrase).
- **Fix applied in `agent/app/providers/speech_to_text/gemini_stt.py`:** Instructed Gemini to detect `detected_language` strictly from the spoken audio rather than the English instruction prompt, and added Unicode block consistency checking (`0x0C80..0x0CFF` Kannada, `0x0D00..0x0D7F` Malayalam, `0x0900..0x097F` Devanagari). Subsequent full run passed `7/7` TTS + `3/3` Kannada STT auto-detect checks cleanly.
- Native field accent evaluation with rural ASHA workers and mothers remains recommended prior to wide field deployment.
