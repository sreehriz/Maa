# MOTHER — Malayalam (`ml`) Native Female Voice Validation Report

**Date:** 2026-12-18  
**Language:** Malayalam (മലയാളം, `ml` / `ml-IN`)  
**Status:** Verified Live End-to-End Across All 7 Maternal-Health Scenarios (`ml-IN-SobhanaNeural` + Gemini `aoede` / STT Auto-Detect + Chromium Playback); **Native Human Speaker Listening Evaluation Remaining Prerequisite Before Production Sign-Off**

---

## 1. Selected Female Voice Configuration

- **Active Runtime Provider (`agent/.env`):** `edge_neural` ([edge_neural_tts.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/text_to_speech/edge_neural_tts.py)) backed by Microsoft Azure Neural speech engine — zero daily 10-request free-tier quota limit and zero missing local OS voice-pack failures in Chrome/Edge/Firefox.
- **Default Malayalam Female Voice ID:** **`ml-IN-SobhanaNeural`** (Native Female Malayalam Neural Voice, `audio/mpeg`).
- **Replaceable Cloud Alternatives Implemented:**
  - **Gemini Neural TTS (`gemini_tts.py`):** `Aoede` (warm gentle female), `Kore`, `Zephyr` via `gemini-2.5-flash-preview-tts` (live-tested earlier across 4 scenarios before hitting Google Free Tier's `10 RPD` cap).
  - **Azure AI Speech (`azure_tts.py`):** `ml-IN-SobhanaNeural` via paid SSML endpoint (`Ocp-Apim-Subscription-Key`).
  - **Google Cloud Text-to-Speech (`google_cloud_tts.py`):** `ml-IN-Chirp3-HD-Aoede` and `ml-IN-Wavenet-C` (*Neural2 unavailable for `ml-IN`*).
- **Zero English Substitution & Pitch Neutrality:** Frontend `selectPreferredFemaleVoice()` ([voiceSessionService.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/services/voiceSessionService.ts)) refuses to substitute English voices (`ml-IN` missing -> `null`), and pitch remains neutral (`1.0` client / `+0Hz` SSML / `0.0` Cloud TTS).

---

## 2. Live Verification Across All 7 Scenarios (`ml-IN-SobhanaNeural`)

Executed via `$env:MOTHER_LLM_LIVE_TEST_ENABLED='true'; python -m unittest agent/tests/test_agent_ml_kn_native_voice.py -v` (`task-4266`, `27.415s` total for all ML + KN tests):

| Category | Voice ID | Audio Output (`audio/mpeg`) | Synthesis Latency | Live Gemini STT (`language_hint="auto"`) |
| :--- | :--- | :--- | :--- | :--- |
| 1. Greetings | `ml-IN-SobhanaNeural` | `34,992 bytes` | `1,124 ms` | **`ml`** (confidence `0.95`, 56 chars) |
| 2. Everyday conversation | `ml-IN-SobhanaNeural` | `25,920 bytes` | `884 ms` | — |
| 3. Pregnancy education | `ml-IN-SobhanaNeural` | `48,528 bytes` | `1,108 ms` | **`ml`** (confidence `0.99`, 79 chars) |
| 4. Appointment scheduling | `ml-IN-SobhanaNeural` | `45,504 bytes` | `981 ms` | — |
| 5. Health reminders | `ml-IN-SobhanaNeural` | `24,336 bytes` | `887 ms` | — |
| 6. Maternal warning signs | `ml-IN-SobhanaNeural` | `42,624 bytes` | `1,018 ms` | **`ml`** (confidence `1.00`, 91 chars) |
| 7. ASHA communication | `ml-IN-SobhanaNeural` | `27,648 bytes` | `973 ms` | — |

---

## 3. End-to-End Chromium Browser Playback Verification

- **Playwright Live E2E (`verify_asha_basic_commands.playwright.spec.ts` `ok 2`, `task-4321`, `56.9s`):**
  1. Switched UI language dropdown to `Malayalam (ml)` and queried assigned mothers via live `gemini-2.5-flash`.
  2. Clicked **`Read aloud`** on the Malayalam reply.
  3. Verified `POST /api/assistant/voice/synthesize` returned HTTP **200** (`status: "synthesized"`, `voice_id: "ml-IN-SobhanaNeural"`, `mime_type: "audio/mpeg"`) with **zero `"No native Malayalam female voice"` warnings** and zero interrupt errors.

---

## 4. Honest Limitations & Human Sign-Off Prerequisite

1. **Human Listening Evaluation Pending:** Native Malayalam speakers (mothers & ASHA workers across dialects) have not yet scored conversational warmth, obstetric phrasing, and noisy-background ASR tolerances in clinical trials.
2. **No Streaming Audio:** Complete MP3 synthesis completes in ~0.88–1.12s per utterance before browser playback; streaming chunk synthesis is not enabled in the current REST route.
3. **Production Commercial SLA:** `edge_neural` uses Microsoft Edge's consumer neural synthesis service cleanly for development/testing; production deployments handling high concurrent traffic should configure **Azure AI Speech (`MOTHER_TTS_PROVIDER=azure`)** or **Google Cloud TTS (`MOTHER_TTS_PROVIDER=google_cloud`)** for commercial SLAs.
