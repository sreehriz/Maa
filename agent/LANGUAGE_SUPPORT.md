# Multilingual & Speech Support (`Stage 3.4` & `Stage 3.5`)

MOTHER supports 5 target languages (`en`, `kn`, `ml`, `hi`, `tcy`) across text routing, Romanised transliteration cues, short conversational replies, mid-conversation language switches, and mixed Kannada/Tulu or Hinglish inputs.

## 1. Text vs. Speech Readiness Matrix

| Language | Code | Native Label | Text Routing (`Stage 3.4`) | Speech-to-Text (`STT`) | Text-to-Speech (`TTS`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| English | `en` | English | Ready (via capable LLM provider) | Remote HTTPS adapter (`openai`/`groq` env) or browser online Web Speech | Remote HTTPS adapter (`openai` env) or browser online synthesis |
| Kannada | `kn` | ಕನ್ನಡ | Ready (Native Unicode + Romanised cues) | Remote HTTPS adapter or browser online Web Speech (`kn-IN`) | Remote HTTPS adapter or browser online synthesis (`kn-IN`) |
| Malayalam | `ml` | മലയാളം | Ready (Native Unicode + Romanised cues) | Remote HTTPS adapter or browser online Web Speech (`ml-IN`) | Remote HTTPS adapter or browser online synthesis (`ml-IN`) |
| Hindi | `hi` | हिन्दी | Ready (Native Unicode + Hinglish cues) | Remote HTTPS adapter or browser online Web Speech (`hi-IN`) | Remote HTTPS adapter or browser online synthesis (`hi-IN`) |
| **Tulu** | `tcy` | ತುಳು | Routing + Romanised/Kannada-script heuristics ready; **requires native speaker QA** | **Unavailable & Unverified** (`stt_supported=False`) | **Unavailable & Unverified** (`tts_supported=False`) |

## 2. Routing Behaviour & Safeguards

- **Dynamic Mid-Conversation Switching:** Each turn updates `session.preferred_language` when detection is confident, allowing seamless switching (e.g., Kannada turn -> Malayalam/English code-switched follow-up).
- **Uncertainty Handling:** When `language_uncertain=True` and the turn is non-emergency, MOTHER asks the user cleanly which language they prefer across all 5 languages rather than silently forcing English.
- **No False Speech Claims:** Speech providers (`SpeechToTextProvider`, `TextToSpeechProvider`) expose explicit per-language availability flags and raise `SpeechProviderUnavailableError` / `TTSProviderUnavailableError` until real, tested speech adapters are wired in Stage 2.
- **Terminology Fidelity:** Language routing never silently rewrites clinical/medical terminology across meaning boundaries.
