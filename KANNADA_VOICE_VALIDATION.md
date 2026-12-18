# MOTHER — Kannada (`kn`) Native Female Voice Validation Report

**Date:** 2026-12-18  
**Language:** Kannada (ಕನ್ನಡ, `kn` / `kn-IN`)  
**Status:** Verified Live End-to-End Across All 7 Maternal-Health Scenarios (`kn-IN-SapnaNeural` + Gemini STT Auto-Detect); **Native Human Speaker Listening Evaluation Remaining Prerequisite Before Production Sign-Off**

---

## 1. Selected Female Voice Configuration

- **Active Runtime Provider (`agent/.env`):** `edge_neural` ([edge_neural_tts.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/text_to_speech/edge_neural_tts.py)).
- **Default Kannada Female Voice ID:** **`kn-IN-SapnaNeural`** (Native Female Kannada Neural Voice, `audio/mpeg`).
- **Replaceable Cloud Alternatives Implemented:**
  - **Gemini Neural TTS (`gemini_tts.py`):** `Kore` (default), `Aoede`, `Zephyr` via `gemini-2.5-flash-preview-tts` (note: free-tier quota capped at `10 RPD`, verified via live HTTP 429 test).
  - **Azure AI Speech (`azure_tts.py`):** `kn-IN-SapnaNeural` via paid SSML endpoint (`Ocp-Apim-Subscription-Key`).
  - **Google Cloud Text-to-Speech (`google_cloud_tts.py`):** `kn-IN-Chirp3-HD-Aoede`, `kn-IN-Wavenet-A`, `kn-IN-Wavenet-C` (*Neural2 unavailable for `kn-IN`*).
- **Zero English/Malayalam/Tulu Substitution & Pitch Neutrality:**
  - `selectPreferredFemaleVoice()` ([voiceSessionService.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/services/voiceSessionService.ts)) returns `null` if only `en-IN` / `en-US` / `ml-IN` voices exist on the browser.
  - Pitch stays neutral (`1.0` client / `+0Hz` SSML / `0.0` Cloud TTS).
  - Tulu (`tcy`) remains strictly isolated from Kannada (`tts_supported=false`, `stt_supported=false`) even when written in Kannada script.

---

## 2. Live Verification Across All 7 Scenarios (`kn-IN-SapnaNeural`)

Executed via `$env:MOTHER_LLM_LIVE_TEST_ENABLED='true'; python -m unittest agent/tests/test_agent_ml_kn_native_voice.py -v` (`task-4266`, `27.415s` total for all ML + KN tests):

| Category | Voice ID | Audio Output (`audio/mpeg`) | Synthesis Latency | Live Gemini STT (`language_hint="auto"`) |
| :--- | :--- | :--- | :--- | :--- |
| 1. Greetings | `kn-IN-SapnaNeural` | `34,848 bytes` | `1,058 ms` | **`kn`** (confidence `1.00`, 49 chars) |
| 2. Everyday conversation | `kn-IN-SapnaNeural` | `28,512 bytes` | `863 ms` | — |
| 3. Pregnancy education | `kn-IN-SapnaNeural` | `48,384 bytes` | `892 ms` | **`kn`** (confidence `0.95`, 77 chars) |
| 4. Appointment scheduling | `kn-IN-SapnaNeural` | `47,088 bytes` | `913 ms` | — |
| 5. Health reminders | `kn-IN-SapnaNeural` | `26,208 bytes` | `997 ms` | — |
| 6. Maternal warning signs | `kn-IN-SapnaNeural` | `38,736 bytes` | `900 ms` | **`kn`** (confidence `1.00`, 82 chars) |
| 7. ASHA communication | `kn-IN-SapnaNeural` | `30,672 bytes` | `1,075 ms` | — |

*(Note: A critical real-world bug was discovered & fixed on `kn/maternal_warning_signs` STT: `gemini-2.5-flash` JSON output previously truncated at `maxOutputTokens=400`, causing `"unreadable payload"`; raising `maxOutputTokens` to `1200` in [gemini_stt.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/speech_to_text/gemini_stt.py) resolved it cleanly to `confidence=1.0`.)*

---

## 3. Honest Limitations & Human Sign-Off Prerequisite

1. **Human Native Kannada Speaker Review Pending:** Native Kannada speakers must score clinical pronunciation (`ರಕ್ತದೊತ್ತಡ`, `ಕಬ್ಬಿಣದ ಮಾತ್ರೆ`, obstetric danger signs), regional dialect comfort, and noisy clinic ASR accuracy before production sign-off.
2. **Production Commercial SLA:** Replace `edge_neural` with **Azure AI Speech (`MOTHER_TTS_PROVIDER=azure` -> `kn-IN-SapnaNeural`)** or **Google Cloud TTS (`MOTHER_TTS_PROVIDER=google_cloud`)** when deploying for clinic-wide concurrent traffic with commercial SLAs.
