# MOTHER — Stage 4.4 Live Multilingual Voice AI Validation Report

**Execution Date (UTC):** 2026-12-17  
**Important Epistemic Notice:** Per-language capabilities are reported independently below. Selecting any of the 5 languages in the UI does **not** mean all 5 are production-ready for speech or native clinical accuracy.

---

## 1. Per-Language Status Matrix (Independent Reporting)

| Language | Code | Text NLU & Continuity | Speech-to-Text (STT) | Text-to-Speech (TTS) | Native Human QA | Production-Ready? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **English** | `en` | **Live Gemini Verified** (Stage 4.1 & 4.8) | **Live Gemini Multimodal STT Verified** (`en` WAV spoken audio → `"Record blood pressure 120 over 80 for checkup"`) | Browser `en-IN` Web Speech + `OpenAICompatibleTTSProvider` (cloud TTS currently unconfigured) | Dev verified | Partial (requires cloud TTS key if consistent server audio needed) |
| **Kannada** | `kn` | **Live Gemini Probe + Mock Verified** | `GeminiMultimodalSTTProvider` configured & mock-tested (`kn`, mixed code-switching); **live native audio untested** | Browser `kn-IN` Web Speech (falls back gracefully to text if OS lacks Kannada voice pack); cloud TTS unconfigured | **Pending native QA** | **No** |
| **Malayalam** | `ml` | **Live Gemini Probe + Mock Verified** | `GeminiMultimodalSTTProvider` configured & mock-tested; **live native audio untested** | Browser `ml-IN` Web Speech (graceful text fallback if voice pack absent); cloud TTS unconfigured | **Pending native QA** | **No** |
| **Hindi** | `hi` | **Live Gemini Probe + Mock Verified** | `GeminiMultimodalSTTProvider` configured & mock-tested; **live native audio untested** | Browser `hi-IN` Web Speech + cloud TTS unconfigured | **Pending native QA** | **No** |
| **Tulu** | `tcy` | Routing probe & text fallback only | **BLOCKED / UNVERIFIED (`stt_supported: false`)** | **BLOCKED / UNVERIFIED (`tts_supported: false`)** | **Pending (requires native Tulu evaluation)** | **No** |

---

## 2. STT / TTS Architecture & Enhancements Implemented

1. **Live Multimodal Backend STT ([gemini_stt.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/speech_to_text/gemini_stt.py)):**
   - Implemented `GeminiMultimodalSTTProvider` calling Google Gemini (`generateContent` with `inlineData` audio) authenticated server-side via `x-goog-api-key` (`MOTHER_STT_PROVIDER=gemini` in local `agent/.env`).
   - Returns structured JSON: `transcript`, `detected_language`, `confidence` (`0.0`–`1.0`), `is_code_switched`, and `noise_or_unclear`.
   - Hooked into [openai_compatible_stt.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/speech_to_text/openai_compatible_stt.py) (`create_stt_provider_from_env`), ignoring incompatible `whisper-1` defaults if left in env.
2. **Noise, Silence & Clinical Uncertainty Gates ([voice_session_manager.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/voice/voice_session_manager.py)):**
   - Rejects empty recordings, invalid MIME types, >5 MB payloads, disguised executables/PDFs/HTML (`MZ`, `%PDF`, `<script`), all-zero audio, and low-energy 16-bit PCM WAV silence (`_is_near_silent_pcm_wav`) before hitting cloud APIs.
   - Surfaces `requires_transcript_confirmation=True`, confidence `< 0.78` warnings, clinical number/BP/ID verification alerts (`_CLINICAL_NUMBER_RE`), `is_code_switched`, and pre-send `urgent_danger_signs_detected`.
3. **Frontend Playback, Rate & Voice Fallback ([AssistantChatPanel.tsx](file:///c:/Users/sree6/.vscode/maternal-health/src/components/assistant/AssistantChatPanel.tsx), [voiceSessionService.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/services/voiceSessionService.ts)):**
   - Added speaking rate selector (`0.85x Slow`, `1.0x Normal`, `1.15x Clear`).
   - Interruptible playback (`Stop speaking` / `Stop audio`, plus auto-stop when tapping microphone), `Repeat last answer` replay, and `selectMatchingBrowserVoice` check refusing silent voice-pack mismatch (displays honest text fallback notice if a browser lacks `kn-IN`/`ml-IN`/`hi-IN` voices).
   - Added **Re-record**, detected-language chip, mixed-speech chip, and confidence percentage inside the editable Transcript Review UI.

---

## 3. Voice Consent & Privacy Architecture

- **Explicit Permission Dialog:** First microphone tap displays the inline **Voice Input Permission & Privacy Notice** requiring explicit user acceptance (`Allow Mic & Start Recording` or `Keep Text-Only`).
- **Ephemeral Processing Only:** No background continuous recording; `MediaStream` tracks stop immediately on stop/unmount; `VoiceSessionManager` drops `raw_bytes` immediately after transcription (`del raw_bytes`); zero audio blobs are persisted in `localStorage`, IndexedDB, or SQLite.
- **No Unverified Clinical Auto-Submit:** Spoken medical readings (`130/85`, `P001`) always pause in editable transcript review before reaching `/api/assistant/message`.

---

## 4. Verification Results

- **Live Gemini STT Validation (`MOTHER_LLM_LIVE_TEST_ENABLED=true`, `BypassSandbox: true`):**
  - `python -m unittest agent.tests.test_agent_stage4_4_live_voice -v` → **1/1 passed (`2.807s`, `OK`)** (verified real spoken English WAV transcription with `120` preserved and Tulu `tcy` blocked cleanly).
- **Deterministic Voice & Multilingual Suites (`BypassSandbox: false`):**
  - `agent/tests/test_agent_stage3_4_multilingual.py`, `test_agent_stage3_5_voice.py`, `test_agent_stage4_4_multilingual_voice.py` → **9/9 passed** (saved in [multilingual_test_results.json](file:///c:/Users/sree6/.vscode/maternal-health/multilingual_test_results.json)).
  - Full offline agent suite (`python -m unittest discover -s agent/tests -v`) → **103 passed, 5 live-API skipped (108 total, `OK`)**.
  - ML suites: `5/5` (`ml/api/tests`), `7/7` (`ml/integration/tests`), `6/6` (`ml/tests`).
  - Frontend build & JS tests: `tsc --noEmit` (`0` errors), `vite build` (`2.30s`), Stage 2.4 (`5/5`), Stage 3.5 (`5/5`), Stage 4.6 (`2/2`).

---

## 5. Known Limitations

1. Cloud server-side TTS (`MOTHER_TTS_PROVIDER`) remains `unconfigured`; spoken output uses browser `window.speechSynthesis` (requiring device OS language packs for `kn-IN`, `ml-IN`, `hi-IN`).
2. Live voice accuracy has been verified with real spoken WAV audio only for **English** (`en`); live native speaker audio recordings for Kannada, Malayalam, Hindi, and Tulu remain pending human QA.
3. Cloud STT/TTS do not function offline (offline voice accurately reports unavailable while text-record local features continue).
