"""Replaceable Text-to-Speech provider factory for MOTHER.

Supports:
- `edge_neural` (`EdgeNeuralTTSProvider` — native `ml-IN-SobhanaNeural`, `kn-IN-SapnaNeural`, `hi-IN-SwaraNeural`, `en-IN-NeerjaNeural`)
- `gemini` (`GeminiMultimodalTTSProvider` — `gemini-2.5-flash-preview-tts`)
- `azure` (`AzureSpeechTTSProvider` — `ml-IN-SobhanaNeural`, `kn-IN-SapnaNeural`, `hi-IN-SwaraNeural`, `en-IN-NeerjaNeural`)
- `google_cloud` (`GoogleCloudTTSProvider` — `ml-IN-Chirp3-HD-Aoede`/`Wavenet-C`, `kn-IN-Chirp3-HD-Aoede`/`Wavenet-A`)
- `openai` / `openai_compatible` (`OpenAICompatibleTTSProvider`)
- `none` / `unconfigured` (`NullUnconfiguredTTSProvider`)
"""

from __future__ import annotations

import os
from typing import Any, Mapping

import httpx
from pydantic import SecretStr

from agent.app.providers.llm.openai_compatible_provider import is_loopback_url
from agent.app.providers.text_to_speech.azure_tts import (
    AzureSpeechTTSProvider,
    build_azure_tts_config_from_env,
)
from agent.app.providers.text_to_speech.base_provider import (
    NullUnconfiguredTTSProvider,
    TextToSpeechProvider,
)
from agent.app.providers.text_to_speech.edge_neural_tts import (
    EdgeNeuralTTSProvider,
    build_edge_neural_tts_config_from_env,
)
from agent.app.providers.text_to_speech.gemini_tts import (
    GeminiMultimodalTTSProvider,
    build_gemini_tts_config_from_env,
)
from agent.app.providers.text_to_speech.google_cloud_tts import (
    GoogleCloudTTSProvider,
    build_google_cloud_tts_config_from_env,
)
from agent.app.providers.text_to_speech.openai_compatible_tts import (
    OpenAICompatibleTTSConfig,
    OpenAICompatibleTTSProvider,
)


def create_tts_provider_from_env(
    environ: Mapping[str, str] | None = None,
    *,
    http_client: httpx.Client | None = None,
) -> TextToSpeechProvider:
    """Resolve configured TTS provider cleanly, failing honest to NullUnconfiguredTTSProvider."""
    env = dict(os.environ if environ is None else environ)
    raw = env.get("MOTHER_TTS_PROVIDER", "").strip().lower()
    if raw in ("", "none", "null", "unconfigured"):
        return NullUnconfiguredTTSProvider()

    if raw in ("edge_neural", "edge", "edge_tts"):
        return EdgeNeuralTTSProvider(build_edge_neural_tts_config_from_env(env))

    if raw in ("gemini", "gemini_tts"):
        cfg = build_gemini_tts_config_from_env(env)
        return GeminiMultimodalTTSProvider(cfg, http_client=http_client) if cfg else NullUnconfiguredTTSProvider()

    if raw in ("azure", "azure_speech"):
        cfg = build_azure_tts_config_from_env(env)
        return AzureSpeechTTSProvider(cfg, http_client=http_client) if cfg else NullUnconfiguredTTSProvider()

    if raw in ("google_cloud", "gcloud", "google_tts"):
        cfg = build_google_cloud_tts_config_from_env(env)
        return GoogleCloudTTSProvider(cfg, http_client=http_client) if cfg else NullUnconfiguredTTSProvider()

    if raw in ("openai", "openai_compatible"):
        base_url = env.get("MOTHER_TTS_BASE_URL", "").strip() or "https://api.openai.com/v1"
        model = env.get("MOTHER_TTS_MODEL", "").strip() or "gpt-4o-mini-tts"
        voice = env.get("MOTHER_TTS_VOICE", "").strip() or "nova"
        api_key = env.get("MOTHER_TTS_API_KEY", "").strip() or env.get("MOTHER_LLM_API_KEY", "").strip()
        if not is_loopback_url(base_url) and not api_key:
            return NullUnconfiguredTTSProvider()
        return OpenAICompatibleTTSProvider(
            OpenAICompatibleTTSConfig(
                provider_name=raw,
                base_url=base_url,
                model_name=model,
                voice_id=voice,
                api_key=SecretStr(api_key) if api_key else None,
                tulu_verified=env.get("MOTHER_TTS_TULU_VERIFIED", "").lower() == "true",
            ),
            http_client=http_client,
        )

    return NullUnconfiguredTTSProvider()


def resolve_tts_provider_name(provider: TextToSpeechProvider) -> str:
    """Safely extract readable TTS provider identifier for API capabilities & logs."""
    name = getattr(provider, "provider_name", None)
    if isinstance(name, str) and name.strip():
        return name.strip()
    if isinstance(provider, NullUnconfiguredTTSProvider):
        return "unconfigured"
    return provider.__class__.__name__.lower()


def describe_tts_provider_catalog() -> dict[str, Any]:
    """Static documentation-backed catalog of native female TTS options for Malayalam & Kannada."""
    return {
        "gemini": {
            "model": "gemini-2.5-flash-preview-tts",
            "ml_female_voices": ["Aoede", "Kore", "Zephyr"],
            "kn_female_voices": ["Kore", "Aoede", "Zephyr"],
            "hi_female_voices": ["Aoede", "Kore", "Zephyr"],
            "en_female_voices": ["Zephyr", "Aoede", "Kore"],
            "streaming_supported_in_adapter": False,
        },
        "azure": {
            "ml_female_voices": ["ml-IN-SobhanaNeural"],
            "kn_female_voices": ["kn-IN-SapnaNeural"],
            "hi_female_voices": ["hi-IN-SwaraNeural"],
            "en_female_voices": ["en-IN-NeerjaNeural"],
            "streaming_supported_in_adapter": True,
        },
        "google_cloud": {
            "ml_female_voices": ["ml-IN-Chirp3-HD-Aoede", "ml-IN-Wavenet-C"],
            "kn_female_voices": ["kn-IN-Chirp3-HD-Aoede", "kn-IN-Wavenet-A", "kn-IN-Wavenet-C"],
            "hi_female_voices": ["hi-IN-Neural2-A", "hi-IN-Wavenet-D"],
            "en_female_voices": ["en-IN-Neural2-A", "en-IN-Wavenet-D"],
            "streaming_supported_in_adapter": False,
        },
    }
