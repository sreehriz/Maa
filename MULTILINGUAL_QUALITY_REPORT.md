# MOTHER Conversational AI 2.0 — Multilingual Quality Report

**Date:** 2026-12-18  
**Supported Text Languages:** English (`en`), Kannada (`kn`), Malayalam (`ml`), Hindi (`hi`), Tulu (`tcy` — guarded text routing only)

---

## 1. Key Enhancements

1. **Auto-Detect vs. Manual Override (`src/types/assistant.ts`, `src/components/assistant/AssistantChatPanel.tsx`, `agent/app/core/language_router.py`):**
   - Added `AssistantLanguagePreference = 'auto' | AssistantLanguageCode` (`Auto-detect language` selector option alongside manual selection).
   - Previously, the UI initialized `preferred_language = 'en'`, forcing `explicit_language_override = 'en'` on every backend turn and suppressing script auto-detection.
   - `LanguageRouter.normalize_code("auto")` now maps to `None`, enabling incoming script and Romanised detection to dynamically set response language and switch client TTS locale (`effectiveVoiceLanguage`) across turns while preserving conversation context.
2. **Strict Tulu (`tcy`) vs. Kannada (`kn`) Separation:**
   - Updated `language_router.py` and `openai_compatible_provider.py` so Tulu inputs (including Tulu written in Kannada script) remain classified as `tcy` and are **never** silently relabeled as Kannada (`kn`).
   - Preserves clinical safety caveats and honest capability disclosure (`stt_supported=false`, `tts_supported=false`, text-based fallback only for `tcy`).

---

## 2. Test Verification by Language & Suite

| Verification Suite | Outcome | Details |
| :--- | :--- | :--- |
| Python Stage 2.0 & 3.4 Multilingual Tests (`test_agent_stage2_0_multilingual.py`, `test_agent_stage3_4_multilingual.py`) | **5 / 5 Passed** (part of 120-test `agent/tests` run) | Covers `auto` normalization, `tcy` non-relabeling, cross-turn language switching with preserved history, Romanised Indian languages, and mixed Kannada/Tulu honesty caveats. |
| Stage 2.2 Synthetic Multilingual Evaluation (`test_18_synthetic_multilingual_evaluation_framework`) | **Passed** | Deterministic evaluation of `en`, `kn`, `ml`, `hi`, `tcy`, and mixed-language routing. |
| Stage 4.4 Multilingual Voice Guards (`test_agent_stage4_4_multilingual_voice.py`) | **3 / 3 Passed** | Covers native/Romanised mixed switching, emergency multilingual escalation, and `tcy` voice gating. |
| Live Gemini Chromium E2E (`verify_asha_basic_commands.playwright.spec.ts` `ok 2`) | **Passed** (`1.0m`) | Authenticated `ASHA001` switched dropdown to `Malayalam (ml)` and sent an English prompt (`Show my assigned mothers.`); real `gemini-2.5-flash` responded in Malayalam script (`[\u0D00-\u0D7F]`) while preserving assigned cohort tool integrity. |
| Deterministic Sub-stage F/G UI Test (`ok 3`) | **Passed** (`8.9s`) | Verified `Auto-detect language` (`value="auto"`) selection in `Conversation language` combobox. |

---

## 3. Honest Language-Specific Status & Limitations

- **English (`en`), Hindi (`hi`), Kannada (`kn`), Malayalam (`ml`):** Text routing, manual selection, auto-detection (`auto`), and browser Web Speech locale selection are implemented; live `gemini-2.5-flash` end-to-end Malayalam response and tool execution were verified in Chromium, while deterministic suites validate `en`, `kn`, `ml`, `hi` routing.
- **Tulu (`tcy`):** Strictly separated from Kannada at the router level, with text-only fallback and explicit limitation notices. Tulu speech-to-text, text-to-speech, and clinical translation fidelity are **NOT verified** and require native Tulu speaker evaluation and dedicated Tulu speech models before claiming production readiness.
- **Optional Live Python Multilingual Matrix Tests:** Skipped in offline unittest discovery (`skipped=5` across `agent/tests`) because `MOTHER_LLM_LIVE_TEST_ENABLED` defaults to false in sandboxed CI runs.
