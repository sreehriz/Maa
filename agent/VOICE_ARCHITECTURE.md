# MOTHER Voice Assistant & Speech Architecture (`Stage 3.5`)

## 1. Architecture Overview

- **Backend STT (`agent/app/providers/speech_to_text/`):**
  - `SpeechToTextProvider`, `NullUnconfiguredSTTProvider` (default), `OpenAICompatibleSTTProvider` (`/audio/transcriptions`), and `create_stt_provider_from_env()`.
- **Backend TTS (`agent/app/providers/text_to_speech/`):**
  - `TextToSpeechProvider`, `NullUnconfiguredTTSProvider` (default), `OpenAICompatibleTTSProvider` (`/audio/speech`), and `create_tts_provider_from_env()`.
- **Voice Session Safety (`agent/app/voice/voice_session_manager.py`):**
  - Ephemeral audio processing only (no background recording, no raw audio persistence).
  - Flags transcripts containing low recognition confidence (`< 0.78`) or clinical numbers/dates/patient IDs for mandatory user review (`requires_transcript_confirmation=True`) before submission.
  - Runs `DangerSignRouter` immediately on transcripts and routes submitted turns through the standard authenticated `AgentOrchestrator`.
- **Authenticated FastAPI Endpoints (`agent/app/api/assistant_routes.py`):**
  - `GET /api/assistant/voice/capabilities`
  - `POST /api/assistant/voice/transcribe`
  - `POST /api/assistant/voice/synthesize`
- **Frontend UI (`src/components/assistant/AssistantChatPanel.tsx`, `AssistantMessageCard.tsx`, `src/services/voiceSessionService.ts`):**
  - Explicit click-to-record Microphone button, recording/transcribing/speaking indicators, editable transcription preview card with clinical uncertainty warning, per-message `Read aloud` / `Stop audio`, and `Repeat last answer`.

## 2. Offline, Language & Privacy Limitations

| Language | Code | Backend STT / TTS Default | Browser Web Speech Fallback (Online Only) | Offline Voice |
| :--- | :--- | :--- | :--- | :--- |
| English | `en` | Unconfigured until `MOTHER_STT_PROVIDER`/`MOTHER_TTS_PROVIDER` set | Browser-dependent (`en-IN`, online) | **Unavailable** |
| Kannada | `kn` | Unconfigured until configured & tested | Browser-dependent (`kn-IN`, online) | **Unavailable** |
| Malayalam | `ml` | Unconfigured until configured & tested | Browser-dependent (`ml-IN`, online) | **Unavailable** |
| Hindi | `hi` | Unconfigured until configured & tested | Browser-dependent (`hi-IN`, online) | **Unavailable** |
| Tulu | `tcy` | **Unverified & Unavailable** (`stt_supported=False`, `tts_supported=False`) | **Unavailable** (`null` locale) | **Unavailable** |

- Text chat remains usable for Tulu (`tcy`) via LLM providers where supported, while offline cloud STT/TTS honestly disables voice recording/synthesis without fabricating transcripts or audio.
