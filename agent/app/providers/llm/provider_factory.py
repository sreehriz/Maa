"""Configurable, vendor-independent LLM provider factory reading env settings safely."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Mapping

import httpx
from pydantic import SecretStr, ValidationError

from agent.app.providers.llm.base_provider import (
    LLMProvider,
    ProviderConfigurationError,
)
from agent.app.providers.llm.null_provider import NullUnconfiguredLLMProvider
from agent.app.providers.llm.openai_compatible_provider import (
    OpenAICompatibleLLMProvider,
    OpenAICompatibleProviderConfig,
    is_loopback_url,
    validate_endpoint_url,
)

RECOMMENDED_PROVIDER = "gemini"
RECOMMENDED_MODEL = "gemini-2.5-flash"


@dataclass(frozen=True)
class _ProviderPreset:
    canonical_name: str
    default_base_url: str | None
    default_model: str | None
    api_key_env_vars: tuple[str, ...]
    requires_api_key: bool
    local_only: bool = False


_PROVIDER_PRESETS: dict[str, _ProviderPreset] = {
    "gemini": _ProviderPreset(
        canonical_name="gemini",
        default_base_url="https://generativelanguage.googleapis.com/v1beta/openai",
        default_model="gemini-2.5-flash",
        api_key_env_vars=("MOTHER_LLM_API_KEY", "GEMINI_API_KEY"),
        requires_api_key=True,
    ),
    "openai": _ProviderPreset(
        canonical_name="openai",
        default_base_url="https://api.openai.com/v1",
        default_model="gpt-4o-mini",
        api_key_env_vars=("MOTHER_LLM_API_KEY", "OPENAI_API_KEY"),
        requires_api_key=True,
    ),
    "groq": _ProviderPreset(
        canonical_name="groq",
        default_base_url="https://api.groq.com/openai/v1",
        default_model="llama-3.3-70b-versatile",
        api_key_env_vars=("MOTHER_LLM_API_KEY", "GROQ_API_KEY"),
        requires_api_key=True,
    ),
    "openai_compatible": _ProviderPreset(
        canonical_name="openai_compatible",
        default_base_url=None,
        default_model=None,
        api_key_env_vars=("MOTHER_LLM_API_KEY",),
        requires_api_key=True,
    ),
    "ollama": _ProviderPreset(
        canonical_name="ollama",
        default_base_url="http://127.0.0.1:11434/v1",
        default_model="llama3.2",
        api_key_env_vars=("MOTHER_LLM_API_KEY",),
        requires_api_key=False,
        local_only=True,
    ),
}

_UNCONFIGURED_VALUES = {"", "none", "null", "unconfigured"}


def _parse_float(raw: str | None, default: float, name: str) -> float:
    if raw is None or not raw.strip():
        return default
    try:
        return float(raw.strip())
    except ValueError as exc:
        raise ProviderConfigurationError(f"Invalid numeric setting for {name}.") from exc


def _parse_int(raw: str | None, default: int, name: str) -> int:
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw.strip())
    except ValueError as exc:
        raise ProviderConfigurationError(f"Invalid integer setting for {name}.") from exc


def _resolve_api_key(
    environ: Mapping[str, str],
    candidates: tuple[str, ...],
) -> str | None:
    for env_name in candidates:
        val = environ.get(env_name, "").strip()
        if val:
            return val
    return None


def create_llm_provider_from_env(
    environ: Mapping[str, str] | None = None,
    *,
    http_client: httpx.Client | None = None,
) -> LLMProvider:
    """Instantiate configured LLMProvider from server environment variables safely.

    Returns NullUnconfiguredLLMProvider when MOTHER_LLM_PROVIDER is unset or
    set to 'unconfigured'/'none'/'null'. Raises ProviderConfigurationError when an
    explicit provider selection has invalid parameters or missing credentials.
    """
    env = os.environ if environ is None else environ
    raw_provider = env.get("MOTHER_LLM_PROVIDER", "").strip().lower()

    if raw_provider in _UNCONFIGURED_VALUES:
        return NullUnconfiguredLLMProvider()

    preset = _PROVIDER_PRESETS.get(raw_provider)
    if preset is None:
        supported = ", ".join(sorted(_PROVIDER_PRESETS.keys()))
        raise ProviderConfigurationError(
            f"Unsupported MOTHER_LLM_PROVIDER '{raw_provider}'. Supported providers: unconfigured, {supported}."
        )

    base_url = env.get("MOTHER_LLM_BASE_URL", "").strip() or preset.default_base_url or ""
    if not base_url:
        raise ProviderConfigurationError(
            f"MOTHER_LLM_BASE_URL is required when MOTHER_LLM_PROVIDER='{preset.canonical_name}'."
        )
    validated_url = validate_endpoint_url(base_url)

    if preset.local_only and not is_loopback_url(validated_url):
        raise ProviderConfigurationError(
            "Local provider 'ollama' must target a loopback URL (http://127.0.0.1 or http://localhost)."
        )

    model_name = env.get("MOTHER_LLM_MODEL", "").strip() or preset.default_model or ""
    if not model_name:
        raise ProviderConfigurationError(
            f"MOTHER_LLM_MODEL is required when MOTHER_LLM_PROVIDER='{preset.canonical_name}'."
        )

    loopback = is_loopback_url(validated_url)
    raw_api_key = _resolve_api_key(env, preset.api_key_env_vars)
    if preset.requires_api_key and not loopback and not raw_api_key:
        expected_vars = " or ".join(preset.api_key_env_vars)
        raise ProviderConfigurationError(
            f"Missing API key for LLM provider '{preset.canonical_name}'. Set {expected_vars} in server environment."
        )

    timeout_seconds = _parse_float(
        env.get("MOTHER_LLM_TIMEOUT_SECONDS"), 20.0, "MOTHER_LLM_TIMEOUT_SECONDS"
    )
    max_retries = _parse_int(
        env.get("MOTHER_LLM_MAX_RETRIES"), 1, "MOTHER_LLM_MAX_RETRIES"
    )
    temperature = _parse_float(
        env.get("MOTHER_LLM_TEMPERATURE"), 0.15, "MOTHER_LLM_TEMPERATURE"
    )
    max_tokens = _parse_int(
        env.get("MOTHER_LLM_MAX_TOKENS"), 700, "MOTHER_LLM_MAX_TOKENS"
    )

    try:
        config = OpenAICompatibleProviderConfig(
            provider_name=preset.canonical_name,
            base_url=validated_url,
            model_name=model_name,
            api_key=SecretStr(raw_api_key) if raw_api_key else None,
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
            temperature=temperature,
            max_tokens=max_tokens,
            supports_offline=loopback,
        )
    except ValidationError as exc:
        raise ProviderConfigurationError(
            f"Invalid LLM provider configuration: {exc.errors()[0].get('msg', 'validation failed')}"
        ) from exc

    return OpenAICompatibleLLMProvider(config, http_client=http_client)


def describe_recommended_provider() -> dict[str, str]:
    """Return non-secret recommendation metadata for documentation and health endpoints."""
    return {
        "recommended_provider": RECOMMENDED_PROVIDER,
        "recommended_model": RECOMMENDED_MODEL,
        "why_recommended": (
            "Strong multilingual text quality across English, Kannada, Malayalam, and Hindi, "
            "low latency, native structured JSON mode, free dev tier, and low per-token cost "
            "via an OpenAI-compatible HTTP adapter without vendor lock-in."
        ),
    }
