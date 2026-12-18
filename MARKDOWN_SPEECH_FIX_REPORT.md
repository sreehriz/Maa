# MOTHER Conversational AI 2.0 — Markdown-to-Speech Normalization Report

**Date:** 2026-12-18  
**Status:** Verified (Frontend + Backend Dual Representation)

---

## 1. Problem Addressed

Prior to Conversational AI 2.0:
- Assistant replies formatted with Markdown (`### Heading`, `**Patient ID:**`, `- **BP:**`, links, fenced code snippets, or JSON payloads) rendered raw `**` characters in chat bubbles (`AssistantMessageCard.tsx`) and were passed directly into `SpeechSynthesisUtterance` and `/api/assistant/voice/synthesize`, causing asterisks, hashtags, brackets, and raw syntax to be read aloud.

---

## 2. Implemented Solution

### 2.1 Dual-Representation Architecture
1. **Rich Visual Representation (`src/components/assistant/SafeMarkdownText.tsx`):**
   - Pure React JSX Markdown renderer inside [AssistantMessageCard.tsx](file:///c:/Users/sree6/.vscode/maternal-health/src/components/assistant/AssistantMessageCard.tsx) supporting headings, bold/italic emphasis, ordered/unordered lists, and safe inline formatting without HTML injection (`dangerouslySetInnerHTML` never used).
2. **Clean Natural-Language Speech Representation (`src/utils/speechNormalizer.ts` & `agent/app/voice/speech_normalizer.py`):**
   - Frontend: `normalizeTextForSpeech()` and `splitIntoSpeechChunks()` in [speechNormalizer.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/utils/speechNormalizer.ts).
   - Backend: `normalize_for_speech()` in [speech_normalizer.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/voice/speech_normalizer.py), automatically populating `speech_text` on `AssistantTurnResponse` via Pydantic `@model_validator` in [intent_models.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/core/intent_models.py) and sanitizing input inside `VoiceSessionManager.synthesize_speech()` ([voice_session_manager.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/voice/voice_session_manager.py)).

### 2.2 Normalization Rules Enforced
- Removes Markdown heading markers (`#`, `##`, `###`) and emphasis tokens (`*`, `**`, `_`, `__`, backticks) without deleting clinical labels or values.
- Converts bullet lists into natural flowing spoken sentences.
- Strips fenced code blocks and raw JSON blocks; keeps descriptive label text from Markdown links while excluding raw URLs.
- Preserves clinical numbers, blood pressure readings (e.g., `120/80 mmHg` -> spoken cleanly as `120 over 80 mmHg`), gestational weeks, and dates accurately.
- Caps excessively long responses cleanly for TTS playback with sentence-aware chunking rather than reading raw UI tool/badge metadata.

---

## 3. Observed Verification Results

- **Python Unit Tests (`test_agent_stage2_0_voice_speech.py`):** All 5 tests passed (Markdown symbols, headings/lists, code blocks/URLs/JSON stripping, long-response sentence cap, `AssistantResponse.speech_text` + female TTS default).
- **Node Unit Tests (`node scripts/run-stage20-voice-tests.mjs`):** `4/4 passed` in `236.62ms`.
- **Chromium Browser E2E (`verify_asha_basic_commands.playwright.spec.ts`):**
  - Visual chat log verified free of raw `**Patient ID:**` and `### Assigned Cohort`.
  - Captured `SpeechSynthesisUtterance` payload verified zero `*` characters, zero `#` characters, and spoken blood pressure `"120 over 80 mmHg"`.
