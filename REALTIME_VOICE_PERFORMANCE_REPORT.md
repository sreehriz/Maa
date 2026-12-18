# MOTHER — Real-Time Text + Voice Performance Report

**Date:** 2026-12-18
**Providers Evaluated:** Gemini `gemini-2.5-flash` (streaming LLM SSE + multimodal STT) + Edge Neural Female TTS (`edge-tts` / `EdgeNeuralTTSProvider`)
**Status:** Verified in live end-to-end backend (`scripts/benchmark-realtime-voice.py`) and live Chromium browser Playwright (`e2e/verify_asha_basic_commands.playwright.spec.ts`)

---

## 1. Architecture Summary

To eliminate full-response blocking before speech starts, the response pipeline now streams end-to-end:

1. **Backend LLM SSE Streaming:**
   - `LLMProvider.stream_response()` (`agent/app/providers/llm/base_provider.py`)
   - `OpenAICompatibleLLMProvider.stream_response()` (`agent/app/providers/llm/openai_compatible_provider.py`)
   - `AgentOrchestrator.handle_turn_stream()` (`agent/app/core/orchestrator.py`)
   - `POST /api/assistant/message/stream` (`agent/app/api/assistant_routes.py`) emitting `status`, `text_delta`, and verified `final` events.
2. **Incremental Frontend Speech Queue:**
   - `extractCompletedSpeechPhrases()` & `StreamingSpeechQueue` (`src/utils/streamingSpeechQueue.ts`)
   - Splits incoming text deltas at natural sentence/phrase boundaries while running Markdown normalization (`normalizeTextForSpeech`), prefetches the next audio chunk concurrently while playing the current chunk, enforces strict playback order, caps automatic spoken chunks (`maxAutoSpokenChunks: 5`), and cancels cleanly by advancing generation IDs whenever a new message or `Stop speaking` is triggered.
3. **Thinking Animation & Automatic Speech:**
   - Replaced static grounding placeholders with an animated three-dot + status indicator (`Assistant is typing`), progressive Markdown rendering (`SafeMarkdownText`), automatic audio playback for relevant responses without requiring a separate `"Read aloud"` click, and a clean `Replay` control (`AssistantMessageCard.tsx`).

---

## 2. Live Latency Benchmark Measurements (`scripts/benchmark-realtime-voice.py`)

Measured against live `gemini-2.5-flash` + live `EdgeNeuralTTSProvider` on Windows (networked run `task-4761`):

| Scenario | Language | Tool(s) Executed | TTFT (ms) | First Phrase Ready (ms) | 1st TTS Chunk Synth (ms) | Time to First Audio (TTFA, ms) | Full Turn Total (ms) | Reply Length (chars) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `mother_en_education` | `en` | — | 1406.0 | 1406.1 | 2872.8 | 4278.9 | 4279.4 | 598 |
| `mother_ml_greeting` | `ml` | — | 1387.7 | 1574.3 | 6281.0 | 7855.3 | 7855.5 | 611 |
| `asha_cohort_ml` | `en` | `get_cohort_risk_status` | 6777.9 | 6870.1 | 1588.5 | 8458.6 | 8975.8 | 2402 |
| `asha_followup_second` | `en` | `get_patient_profile` | 2111.2 | 2255.3 | 4068.3 | 6323.7 | 6323.9 | 1853 |
| `asha_kn_tasks` | `kn` | `search_assigned_mothers` | 1989.5 | 2197.4 | 2371.6 | 4569.1 | 4569.4 | 1250 |

- **Median TTFT (including tool turns):** `1989.5 ms` (`~1.39–1.41 s` on direct knowledge turns)
- **Median TTFA:** `6323.7 ms`
- **Direct Edge Neural TTS Latency (standalone short sentence):**
  - Malayalam (`ml-IN-SobhanaNeural`): `842.1 ms` (benchmark script); range `818–1368 ms` across all 7 clinical categories (`test_04_live_malayalam_and_kannada_tts_and_stt_roundtrip`)
  - Kannada (`kn-IN-SapnaNeural`): `1226.7 ms` (benchmark script); range `833–985 ms` across all 7 clinical categories
- **Direct Gemini STT Latency (short clip roundtrip):**
  - Malayalam (`ml`): `1493.6 ms` (`confidence: 1.0`)
  - Kannada (`kn`): `1568.4 ms` (`confidence: 1.0`)

---

## 3. Cancellation & Concurrency Controls Validated

- Deterministic Node unit suite `scripts/run-stage20-voice-tests.mjs` (`8/8 passed`): verified `StreamingSpeechQueue` strict FIFO ordering across async out-of-order synthesis completions and immediate cancellation on generation change.
- Chromium Playwright test `verify_asha_basic_commands.playwright.spec.ts` (`4/4 passed`, `1.2m`): verified `Stop speaking`, `Pause` / `Resume`, `Replay audio`, and `Stop audio` never trigger false `"Browser speech synthesis was interrupted."` banners when cancelling Web Speech utterances.
- Remaining architectural constraint: offline mode does not synthesize neural speech when `edge-tts` / cloud APIs are unreachable and honestly displays unavailability instead of inventing audio or responses.
