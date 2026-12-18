# MOTHER Conversational AI 2.0 — Voice Humanization Report

**Date:** 2026-12-18  
**Status:** Implemented & Verified (Browser Neural Female Selection + Speech Normalization + Mocked Backend TTS Unit Tests; Native Human Audio QA & Backend TTS Provider Keys Pending)

---

## 1. Summary of Human-Like Female Voice Upgrades

1. **Default Female Neural Voice Selection (`src/services/voiceSessionService.ts`):**
   - Implemented `selectPreferredFemaleVoice()` to prioritize natural/neural female voices across Indian locales (`en-IN` and native regional languages) over male voices.
   - Prioritized female neural voice candidates include `Microsoft Neerja Online (Natural) - English (India)` (`en-IN`), `Swara` (`hi-IN`), `Sapna` (`kn-IN`), and `Sobhana` (`ml-IN`).
   - Verified in Chromium Playwright (`verify_asha_basic_commands.playwright.spec.ts`) that when both `Microsoft Ravi - English (India)` (male) and `Microsoft Neerja Online (Natural) - English (India)` (female) are present, `Microsoft Neerja Online (Natural) - English (India)` is automatically selected.
2. **Backend Female Voice Default (`agent/app/providers/text_to_speech/openai_compatible_tts.py`):**
   - Set default voice parameter to female `"nova"` for OpenAI-compatible TTS requests.
   - Audited `agent/.env`: `MOTHER_TTS_PROVIDER` remains `unconfigured` (`NullUnconfiguredTTSProvider`), so server synthesis continues failing closed/honest while client-side neural Web Speech API provides female voice playback without audio fabrication.
3. **Natural Conversational Rhythm & Playback Controls (`src/services/voiceSessionService.ts`, `src/components/assistant/AssistantChatPanel.tsx`, `src/components/assistant/AssistantMessageCard.tsx`):**
   - Configured conversational cadence defaults: `PREFERRED_CONVERSATIONAL_RATE_DEFAULT = 0.96`, `PREFERRED_FEMALE_PITCH = 1.04`, and sentence-boundary pacing via `splitIntoSpeechChunks()` (`INTER_SENTENCE_PAUSE_MS = 240`).
   - Added full **Pause**, **Resume**, **Stop speaking / Stop audio**, and **Read aloud (Replay)** controls synchronized with sentence-chunked playback.
   - Fixed the false `"Browser speech synthesis was interrupted."` warning banner on intentional `SpeechSynthesis.cancel()` (`Stop` / replay switching) and verified zero spurious banners in Playwright.

---

## 2. Verification Summary

| Check | Outcome | Evidence |
| :--- | :--- | :--- |
| Node Voice & Speech Normalization Suite (`node scripts/run-stage20-voice-tests.mjs`) | **4 / 4 Passed** (`236.62ms`) | Verifies `selectPreferredFemaleVoice` (`en-IN` & regional female voices over male voices) and `splitIntoSpeechChunks`. |
| Python Voice & Normalization Suite (`test_agent_stage2_0_voice_speech.py`) | **5 / 5 Passed** | Included in 120-test `agent/tests` run; validates backend `speech_text` auto-population & female `"nova"` default. |
| Stage 3.5 Client Voice Guards (`node scripts/run-stage35-voice-tests.mjs`) | **5 / 5 Passed** (`191.99ms`) | Verifies locale fallback, clinical number confirmation gating, and honest Tulu/offline unavailability. |
| Chromium Playwright Interrupt & Voice Check (`verify_asha_basic_commands.playwright.spec.ts`) | **Passed** (`5.2s`) | Verifies `Microsoft Neerja Online` selection, Pause -> Resume -> Stop lifecycle, and 0 interrupt error banners. |

---

## 3. Honest Limitations & Remaining Prerequisites

- **Backend TTS Provider:** No third-party Python TTS package or live external neural TTS key is configured in `agent/.env` (`MOTHER_TTS_PROVIDER=unconfigured`). OpenAI-compatible `"nova"` TTS is unit-tested against mocked HTTP only.
- **Perceptual Audio Quality:** Objective speech normalization and voice-ranking logic are verified; formal listening evaluation by native regional speakers across noisy rural mobile conditions remains a human QA prerequisite.
- **Tulu Voice:** Native Tulu (`tcy`) speech synthesis and recognition remain disabled/unverified (`tts_supported=false`, `stt_supported=false`) with honest text-based interaction fallback.
