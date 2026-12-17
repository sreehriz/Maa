"""OpenAI-compatible HTTPS Text-to-Speech adapter (Stage 3.5)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Mapping

import httpx
from pydantic import SecretStr

from agent.app.providers.llm.openai_compatible_provider import (
    is_loopback_url,
    validate_endpoint_url,
)
from agent.app.providers.text_to_speech.base_provider import (
    NullUnconfiguredTTSProvider,
    SynthesisResult,
    TextToSpeechProvider,
    TTSLanguageSupport,
    TTSProviderUnavailableError,
)

_VERIFIED_REMOTE_TTS_LANGS = frozenset({"en", "kn", "ml", "hi"})


@dataclass(frozen=True)
class OpenAICompatibleTTSConfig:
    provider_name: str
    base_url: str
    model_name: str
    voice_id: str = "alloy"
    api_key: SecretStr | None = None
    timeout_seconds: float = 20.0
    tulu_verified: bool = False


class OpenAICompatibleTTSProvider(TextToSpeechProvider):
    """HTTP /audio/speech TTS adapter over httpx keeping Tulu & offline honesty explicit."""

    def __init__(
        self,
        config: OpenAICompatibleTTSConfig,
        *,
        http_client: httpx.Client | None = None,
    ) -> None:
        validated_url = validate_endpoint_url(config.base_url)
        if not is_loopback_url(validated_url) and (
            config.api_key is None or not config.api_key.get_secret_value().strip()
        ):
            raise ValueError("Missing API key for remote TTS provider.")
        self._config = OpenAICompatibleTTSConfig(
            provider_name=config.provider_name,
            base_url=validated_url,
            model_name=config.model_name,
            voice_id=config.voice_id,
            api_key=config.api_key,
            timeout_seconds=config.timeout_seconds,
            tulu_verified=config.tulu_verified,
        )
        self._owns_client = http_client is None
        self._client = http_client or httpx.Client(timeout=config.timeout_seconds)

    @property
    def provider_name(self) -> str:
        return self._config.provider_name

    def get_language_support(self, language_code: str) -> TTSLanguageSupport:
        code = (language_code or "").strip().lower()
        if code == "tcy" and not self._config.tulu_verified:
            return TTSLanguageSupport(
                language_code="tcy",
                tts_supported=False,
                available_voices=(),
                status_note="Tulu voice synthesis is unverified and unavailable.",
            )
        if code in _VERIFIED_REMOTE_TTS_LANGS or (code == "tcy" and self._config.tulu_verified):
            return TTSLanguageSupport(
                language_code=code,
                tts_supported=True,
                available_voices=(self._config.voice_id,),
                status_note=f"Remote TTS configured ({self._config.provider_name}/{self._config.model_name}; requires internet).",
            )
        return TTSLanguageSupport(
            language_code=code,
            tts_supported=False,
            available_voices=(),
            status_note=f"Language '{code}' is not configured for speech synthesis.",
        )

    def synthesize(
        self,
        text: str,
        *,
        language_code: str,
        offline: bool = False,
    ) -> SynthesisResult:
        if offline:
            raise TTSProviderUnavailableError(
                "Cloud text-to-speech is unavailable while offline."
            )
        clean_text = text.strip()
        if not clean_text:
            raise TTSProviderUnavailableError("Empty text cannot be synthesized to speech.")
        support = self.get_language_support(language_code)
        if not support.tts_supported:
            raise TTSProviderUnavailableError(support.status_note)

        headers = {"Content-Type": "application/json"}
        if self._config.api_key is not None:
            secret = self._config.api_key.get_secret_value().strip()
            if secret:
                headers["Authorization"] = f"Bearer {secret}"

        endpoint = f"{self._config.base_url}/audio/speech"
        body = {
            "model": self._config.model_name,
            "voice": self._config.voice_id,
            "input": clean_text[:2000],
            "response_format": "mp3",
        }
        try:
            resp = self._client.post(
                endpoint,
                headers=headers,
                json=body,
                timeout=self._config.timeout_seconds,
            )
        except httpx.TimeoutException as exc:
            raise TTSProviderUnavailableError("Speech synthesis timed out.") from exc
        except httpx.HTTPError as exc:
            raise TTSProviderUnavailableError("Speech synthesis network failure.") from exc

        if resp.status_code != 200 or not resp.content:
            raise TTSProviderUnavailableError(
                f"Speech synthesis service unavailable (HTTP {resp.status_code})."
            )
        return SynthesisResult(
            audio_bytes=resp.content,
            mime_type=resp.headers.get("content-type", "audio/mpeg"),
            language_code=language_code.strip().lower(),
            voice_id=self._config.voice_id,
        )


def create_tts_provider_from_env(
    environ: Mapping[str, str] | None = None,
    *,
    http_client: httpx.Client | None = None,
) -> TextToSpeechProvider:
    """Resolve TTS provider safely from env, defaulting to NullUnconfiguredTTSProvider."""
    env = os.environ if environ is None else environ
    raw = env.get("MOTHER_TTS_PROVIDER", "").strip().lower()
    if raw in ("", "none", "null", "unconfigured"):
        return NullUnconfiguredTTSProvider()
    if raw in ("openai", "openai_compatible"):
        base_url = env.get("MOTHER_TTS_BASE_URL", "").strip() or "https://api.openai.com/v1"
        model = env.get("MOTHER_TTS_MODEL", "").strip() or "gpt-4o-mini-tts"
        voice = env.get("MOTHER_TTS_VOICE", "").strip() or "alloy"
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
