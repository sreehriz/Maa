# MOTHER — TTS Provider Evaluation & Comparison Report

**Date:** 2026-12-18  
**Target Languages Evaluated:** Malayalam (`ml-IN`), Kannada (`kn-IN`), Hindi (`hi-IN`), Indian English (`en-IN`), plus isolated Tulu boundary (`tcy`)

---

## 1. Provider Architecture & Comparison Matrix

All providers implement [TextToSpeechProvider](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/text_to_speech/base_provider.py) and resolve via [provider_factory.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/providers/text_to_speech/provider_factory.py).

| Criterion | Edge Neural (`edge_neural_tts.py`) — **Active** | Microsoft Azure AI Speech (`azure_tts.py`) | Google Cloud TTS (`google_cloud_tts.py`) | Google Gemini Neural TTS (`gemini_tts.py`) |
| :--- | :--- | :--- | :--- | :--- |
| **Malayalam Female Voice** | **`ml-IN-SobhanaNeural`** | `ml-IN-SobhanaNeural` | `ml-IN-Chirp3-HD-Aoede`, `ml-IN-Wavenet-C` (*no Neural2*) | `Aoede`, `Kore`, `Zephyr` |
| **Kannada Female Voice** | **`kn-IN-SapnaNeural`** | `kn-IN-SapnaNeural` | `kn-IN-Chirp3-HD-Aoede`, `kn-IN-Wavenet-A`/`C` (*no Neural2*) | `Kore`, `Aoede`, `Zephyr` |
| **Hindi / English Female** | `hi-IN-SwaraNeural` / `en-IN-NeerjaNeural` | `hi-IN-SwaraNeural` / `en-IN-NeerjaNeural` | `hi-IN-Neural2-A` / `en-IN-Neural2-A` | `Aoede` / `Zephyr` |
| **Tulu (`tcy`) Support** | Disabled (`tts_supported=false`) | Disabled (`tts_supported=false`) | Disabled (`tts_supported=false`) | Disabled (`tts_supported=false`) |
| **Measured Live Latency** | **`863ms – 1,124ms`** (14 live tests: 7 `ml` + 7 `kn`, MP3) | Mock HTTP unit-tested (no key locally) | Mock HTTP unit-tested (no key locally) | `~3.5s – 5.83s` live `ml` probe (WAV; PCM conversion) |
| **Quota / Cost Profile** | Free / zero API key in dev; relies on Edge WSS availability | Enterprise paid Azure SLA | Enterprise paid GCP per-char billing | Free Tier capped at **`10 RPD`** (`HTTP 429` observed); paid tier needed for scale |
| **Streaming in Adapter** | Collects stream into MP3 (`audio/mpeg`) inside isolated thread | Batch MP3 via SSML HTTPS POST | Batch MP3 via REST v1 | Batch WAV (PCM wrapper) |

---

## 2. Final Provider Decision

- **Current Runtime (`agent/.env`):** **`edge_neural`** (`ml-IN-SobhanaNeural`, `kn-IN-SapnaNeural`, `hi-IN-SwaraNeural`, `en-IN-NeerjaNeural`) — solves BOTH the missing local Chrome/Windows Indic voice-pack issue AND Google Gemini's `10 requests/day` Free Tier cap, delivering **~1s native regional female neural audio** across all 14 Malayalam and Kannada clinical scenarios.
- **Production Upgrade Path:** Switch `MOTHER_TTS_PROVIDER=azure` (`MOTHER_AZURE_SPEECH_KEY`) or `MOTHER_TTS_PROVIDER=google_cloud` (`MOTHER_GOOGLE_CLOUD_TTS_API_KEY`) in `agent/.env` with **zero frontend/application code changes** to gain contractual cloud SLAs while keeping the exact same **`ml-IN-SobhanaNeural`** / **`kn-IN-SapnaNeural`** or **`ml-IN-Chirp3-HD-Aoede`** / **`kn-IN-Chirp3-HD-Aoede`** female neural voice profiles.
