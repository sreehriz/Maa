# MOTHER — Voice Routing & Speech Normalization Architecture

**Date:** 2026-12-18  
**Backend Entry:** [assistant_routes.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/api/assistant_routes.py), [voice_session_manager.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/voice/voice_session_manager.py)  
**Frontend Entry:** [AssistantChatPanel.tsx](file:///c:/Users/sree6/.vscode/maternal-health/src/components/assistant/AssistantChatPanel.tsx), [voiceSessionService.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/services/voiceSessionService.ts)

---

## 1. End-to-End Multilingual Voice Flow

1. **Spoken Input (Optional Mic -> Explicit Consent -> Review):**
   - Clicking Record shows the explicit privacy notice (`Voice Input Permission & Privacy Notice`) before accessing the microphone (`MediaRecorder` or browser `SpeechRecognition`).
   - When backend Gemini STT is configured (`MOTHER_STT_PROVIDER=gemini`) and Conversation language is set to **`Auto-detect language` (`auto`)**, [AssistantChatPanel.tsx](file:///c:/Users/sree6/.vscode/maternal-health/src/components/assistant/AssistantChatPanel.tsx) sends `language_hint: "auto"` to `/api/assistant/voice/transcribe`.
   - [gemini_stt.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/speech_to_text/gemini_stt.py) outputs native Malayalam (`ml`), Kannada (`kn`), Hindi (`hi`), or English (`en`) script + confidence + code-switch flag, triggers transcript verification review before sending (mandatory when confidence `< 0.78` or clinical values are heard), and detects obstetric danger terms immediately.
2. **Agent Understanding & Dual Representation:**
   - [language_router.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/core/language_router.py) routes `'auto'` (`normalize_code("auto") -> None`) to match user script/speech, keeps Tulu (`tcy`) isolated from Kannada (`kn`), and preserves conversation context across mid-chat language switches.
   - `AssistantTurnResponse` preserves two distinct representations:
     - `reply_text`: Structured Markdown for [SafeMarkdownText.tsx](file:///c:/Users/sree6/.vscode/maternal-health/src/components/assistant/SafeMarkdownText.tsx) visual rendering.
     - `speech_text`: Sanitized natural prose produced by [speech_normalizer.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/voice/speech_normalizer.py) / [speechNormalizer.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/utils/speechNormalizer.ts) stripping `**`, `*`, `#`, code blocks, JSON payloads, and UI badges while handling Indic combining marks (`\u0D00-\u0D7F`, `\u0C80-\u0CFF`).
3. **Strict Language-Locked Female Voice Routing & Playback:**
   - **Rule:** Malayalam text → Malayalam female TTS (`Aoede` / `ml-IN-SobhanaNeural` / `ml-IN-Chirp3-HD-Aoede`); Kannada text → Kannada female TTS (`Kore` / `kn-IN-SapnaNeural` / `kn-IN-Chirp3-HD-Aoede`); Hindi → Hindi female; English → Indian English female (`Zephyr` / `Microsoft Neerja Online`); Tulu (`tcy`) → blocked unless verified.
   - **Zero Cross-Language Substitution:** If backend synthesis is unavailable and no browser voice matching `ml-*` or `kn-*` exists locally, playback displays a clear notice rather than speaking Malayalam/Kannada in English.
   - **Natural Pacing & Controls:** Supports `0.85x`, `1.0x` (`0.96` conversational default), `1.15x` speeds, `1.0` neutral pitch, sentence-chunked pauses (`240ms`), **Pause / Resume / Stop / Replay**, and collapsible glassmorphism **Voice settings**.

---

## 2. Security, Privacy & Ephemeral Caching Controls

- **Backend-Only Secrets:** All API keys (`MOTHER_LLM_API_KEY`, `MOTHER_TTS_API_KEY`, `MOTHER_AZURE_SPEECH_KEY`, `MOTHER_GOOGLE_CLOUD_TTS_API_KEY`) stay exclusively on the FastAPI backend (`agent/.env`); never exposed to Vite bundles.
- **No Persistent Audio/Transcript Retention:**
  - Server STT immediately dereferences audio bytes (`del raw_bytes` in `finally`).
  - Server TTS cache (`_tts_cache` in `VoiceSessionManager`, max 24 entries, TTL 300s, <= 600 chars) and client replay cache (`audioCacheRef`, max 12 entries) stay strictly in volatile memory keyed by `SHA-256` hash (`cache_hit` telemetry returned without logging text) and wipe cleanly on New Chat, actor change, or unmount.
- **Authenticated Endpoints:** `/api/assistant/voice/transcribe` and `/api/assistant/voice/synthesize` require verified Bearer session tokens (`HTTP 401` when unauthenticated) and reject executable payloads, empty audio, near-silent PCM, or offline synthesis attempts without fabrication.
