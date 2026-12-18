# MOTHER — Malayalam (മലയാളം) STT & TTS Validation Report

**Date:** 2026-12-18
**Selected TTS Provider / Voice:** `EdgeNeuralTTSProvider` — `ml-IN-SobhanaNeural` (`audio/mpeg`)
**Selected STT Provider / Model:** `GeminiMultimodalSTTProvider` — `gemini-2.5-flash` (inline audio transcription + maternal domain prompt + script verification)

---

## 1. Automated & Live Verification Results

All tests executed in `agent/tests/test_agent_ml_kn_native_voice.py` with `MOTHER_LLM_LIVE_TEST_ENABLED=true` (`task-4761`, **8/8 passed** across Stage 4.1 + Native ML/KN suite) and live Playwright UI verification (`task-4824`):

| Scenario Category | Voice ID | Mime Type | Audio Size (bytes) | Live TTS Latency (ms) | Live Auto-Detect STT |
| --- | --- | --- | --- | --- | --- |
| `greetings` | `ml-IN-SobhanaNeural` | `audio/mpeg` | 34,992 | 1368 | `detected=ml`, `confidence=0.98`, `len=55` |
| `everyday_conversation` | `ml-IN-SobhanaNeural` | `audio/mpeg` | 25,920 | 907 | — |
| `pregnancy_education` | `ml-IN-SobhanaNeural` | `audio/mpeg` | 48,528 | 1149 | `detected=ml`, `confidence=0.95`, `len=82` |
| `appointment_scheduling` | `ml-IN-SobhanaNeural` | `audio/mpeg` | 45,504 | 961 | — |
| `health_reminders` | `ml-IN-SobhanaNeural` | `audio/mpeg` | 24,336 | 818 | — |
| `maternal_warning_signs` | `ml-IN-SobhanaNeural` | `audio/mpeg` | 42,624 | 1002 | `detected=ml`, `confidence=1.0`, `len=93` |
| `asha_worker_communication` | `ml-IN-SobhanaNeural` | `audio/mpeg` | 27,648 | 911 | — |

Additional direct roundtrip check (`scripts/benchmark-realtime-voice.py`):
- Prompt: `"അടുത്ത പരിശോധന എപ്പോഴാണ്?"`
- Edge TTS: `842.1 ms` | Gemini STT: `1493.6 ms` | Confidence: `1.0` | Exact transcript match: `"അടുത്ത പരിശോധന എപ്പോഴാണ്?"`

## 2. Live Browser E2E Verification (`verify_asha_basic_commands.playwright.spec.ts`)

- Switched active conversation language selector to `ml` (Malayalam) in ASHA Assistant UI.
- Verified backend Gemini `gemini-2.5-flash` streamed Malayalam script (`[\u0D00-\u0D7F]`) automatically without manual button press.
- Verified live `/api/assistant/voice/synthesize` returned `HTTP 200`, `status: "synthesized"`, `voice_id: "ml-IN-SobhanaNeural"`, `mime_type: "audio/mpeg"`, with zero `"No native Malayalam female voice"` warnings and zero interruption banners.

## 3. Domain & Normalization Quality Checks

- **Markdown Speech Cleaning (`normalize_for_speech`):** Headings (`###`), asterisks (`**`), and lists convert cleanly to natural spoken Malayalam text (`test_02_markdown_normalization_across_all_malayalam_and_kannada_scenarios` passed).
- **Clinical Number Confirmation:** Low-confidence BP values (e.g., `"രക്തസമ്മർദ്ദം 140/90"` at `confidence=0.62`) trigger explicit Malayalam confirmation (`test_03b_maternal_vocab_and_clinical_bp_confirmation` passed).
- **Human Native-Speaker Listening Audit:** Automated synthesis and auto-detect STT roundtrips are verified, while formal evaluation by native Malayalam-speaking healthcare workers in rural field acoustic environments remains an external operational milestone.
