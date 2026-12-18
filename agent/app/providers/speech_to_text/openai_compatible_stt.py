"""OpenAI-compatible HTTPS Speech-to-Text adapter (Stage 3.5).

Honest capabilities:
- Supports en, kn, ml, hi when configured against a verified Whisper/STT endpoint.
- Explicitly keeps Tulu (tcy) stt_supported=False unless verified & enabled.
- Never fabricates offline speech recognition.
"""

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
from agent.app.providers.speech_to_text.base_provider import (
    NullUnconfiguredSTTProvider,
    SpeechProviderUnavailableError,
    SpeechToTextProvider,
    STTLanguageSupport,
    TranscriptionResult,
)

_VERIFIED_REMOTE_STT_LANGS = frozenset({"en", "kn", "ml", "hi"})


@dataclass(frozen=True)
class OpenAICompatibleSTTConfig:
    provider_name: str
    base_url: str
    model_name: str
    api_key: SecretStr | None = None
    timeout_seconds: float = 25.0
    tulu_verified: bool = False


class OpenAICompatibleSTTProvider(SpeechToTextProvider):
    """HTTP /audio/transcriptions STT adapter over httpx with strict Tulu & offline honesty."""

    def __init__(
        self,
        config: OpenAICompatibleSTTConfig,
        *,
        http_client: httpx.Client | None = None,
    ) -> None:
        validated_url = validate_endpoint_url(config.base_url)
        if not is_loopback_url(validated_url) and (
            config.api_key is None or not config.api_key.get_secret_value().strip()
        ):
            raise ValueError("Missing API key for remote STT provider.")
        self._config = OpenAICompatibleSTTConfig(
            provider_name=config.provider_name,
            base_url=validated_url,
            model_name=config.model_name,
            api_key=config.api_key,
            timeout_seconds=config.timeout_seconds,
            tulu_verified=config.tulu_verified,
        )
        self._owns_client = http_client is None
        self._client = http_client or httpx.Client(timeout=config.timeout_seconds)

    @property
    def provider_name(self) -> str:
        return self._config.provider_name

    def get_language_support(self, language_code: str) -> STTLanguageSupport:
        code = (language_code or "").strip().lower()
        if code == "tcy" and not self._config.tulu_verified:
            return STTLanguageSupport(
                language_code="tcy",
                stt_supported=False,
                status_note=(
                    "Tulu speech recognition is unverified on the configured cloud STT model; "
                    "please type Tulu or switch to a verified voice language."
                ),
            )
        if code in _VERIFIED_REMOTE_STT_LANGS or (code == "tcy" and self._config.tulu_verified):
            return STTLanguageSupport(
                language_code=code,
                stt_supported=True,
                status_note=f"Remote STT configured ({self._config.provider_name}/{self._config.model_name}; requires internet).",
            )
        return STTLanguageSupport(
            language_code=code,
            stt_supported=False,
            status_note=f"Language '{code}' is not configured for speech recognition.",
        )

    def transcribe(
        self,
        audio_bytes: bytes,
        *,
        language_hint: str | None = None,
        offline: bool = False,
    ) -> TranscriptionResult:
        if offline:
            raise SpeechProviderUnavailableError(
                "Cloud speech-to-text is unavailable while offline."
            )
        if not audio_bytes:
            raise SpeechProviderUnavailableError("No recorded speech audio was received.")
        hint = (language_hint or "en").strip().lower()
        support = self.get_language_support(hint)
        if not support.stt_supported:
            raise SpeechProviderUnavailableError(support.status_note)

        headers: dict[str, str] = {}
        if self._config.api_key is not None:
            secret = self._config.api_key.get_secret_value().strip()
            if secret:
                headers["Authorization"] = f"Bearer {secret}"

        endpoint = f"{self._config.base_url}/audio/transcriptions"
        data = {"model": self._config.model_name, "language": hint}
        files = {"file": ("recording.webm", audio_bytes, "audio/webm")}
        try:
            resp = self._client.post(
                endpoint,
                headers=headers,
                data=data,
                files=files,
                timeout=self._config.timeout_seconds,
            )
        except httpx.TimeoutException as exc:
            raise SpeechProviderUnavailableError(
                "Speech recognition timed out. Please retry or type your message."
            ) from exc
        except httpx.HTTPError as exc:
            raise SpeechProviderUnavailableError(
                "Speech recognition network request failed."
            ) from exc

        if resp.status_code != 200:
            raise SpeechProviderUnavailableError(
                f"Speech recognition service unavailable (HTTP {resp.status_code})."
            )

        payload = resp.json()
        text = str(payload.get("text") or "").strip()
        if not text:
            raise SpeechProviderUnavailableError(
                "No clear speech was detected in the recording. Please try speaking again."
            )
        conf_val = payload.get("confidence")
        conf = float(conf_val) if isinstance(conf_val, (int, float)) else None
        detected_lang = str(payload.get("language") or hint).strip().lower()
        return TranscriptionResult(
            text=text,
            language_code=detected_lang,
            confidence=conf,
            is_code_switched=bool(payload.get("is_code_switched", False)),
        )


def create_stt_provider_from_env(
    environ: Mapping[str, str] | None = None,
    *,
    http_client: httpx.Client | None = None,
) -> SpeechToTextProvider:
    """Resolve STT provider from env safely, defaulting to NullUnconfiguredSTTProvider."""
    env = os.environ if environ is None else environ
    raw = env.get("MOTHER_STT_PROVIDER", "").strip().lower()
    if raw in ("", "none", "null", "unconfigured"):
        return NullUnconfiguredSTTProvider()
    if raw == "gemini":
        from agent.app.providers.speech_to_text.gemini_stt import (
            GeminiMultimodalSTTProvider,
            GeminiSTTConfig,
        )

        api_key = (
            env.get("MOTHER_STT_API_KEY", "").strip()
            or env.get("MOTHER_LLM_API_KEY", "").strip()
            or env.get("GEMINI_API_KEY", "").strip()
        )
        if not api_key:
            return NullUnconfiguredSTTProvider()
        raw_base = env.get("MOTHER_STT_BASE_URL", "").strip()
        base_url = (
            raw_base
            if raw_base and ("generativelanguage.googleapis.com" in raw_base or is_loopback_url(raw_base))
            else "https://generativelanguage.googleapis.com/v1beta"
        )
        raw_model = env.get("MOTHER_STT_MODEL", "").strip()
        model = (
            raw_model
            if raw_model and "gemini" in raw_model.lower()
            else (env.get("MOTHER_LLM_MODEL", "").strip() or "gemini-2.5-flash")
        )
        raw_timeout = env.get("MOTHER_STT_TIMEOUT_SECONDS", "").strip() or "45"
        try:
            stt_timeout = max(5.0, float(raw_timeout))
        except ValueError:
            stt_timeout = 45.0
        return GeminiMultimodalSTTProvider(
            GeminiSTTConfig(
                model_name=model,
                base_url=base_url,
                api_key=SecretStr(api_key),
                timeout_seconds=stt_timeout,
                tulu_verified=env.get("MOTHER_STT_TULU_VERIFIED", "").lower() == "true",
            ),
            http_client=http_client,
        )
    if raw in ("openai", "groq", "openai_compatible"):
        base_url = env.get("MOTHER_STT_BASE_URL", "").strip() or (
            "https://api.groq.com/openai/v1"
            if raw == "groq"
            else "https://api.openai.com/v1"
        )
        model = env.get("MOTHER_STT_MODEL", "").strip() or (
            "whisper-large-v3-turbo" if raw == "groq" else "whisper-1"
        )
        api_key = env.get("MOTHER_STT_API_KEY", "").strip() or env.get("MOTHER_LLM_API_KEY", "").strip()
        if not is_loopback_url(base_url) and not api_key:
            return NullUnconfiguredSTTProvider()
        return OpenAICompatibleSTTProvider(
            OpenAICompatibleSTTConfig(
                provider_name=raw,
                base_url=base_url,
                model_name=model,
                api_key=SecretStr(api_key) if api_key else None,
                tulu_verified=env.get("MOTHER_STT_TULU_VERIFIED", "").lower() == "true",
            ),
            http_client=http_client,
        )
    return NullUnconfiguredSTTProvider()
