"""Safe unconfigured LLM provider preserving honest Stage 1 fallback behaviour."""

from __future__ import annotations

from typing import Any

from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
    ProviderNotConfiguredError,
)


class NullUnconfiguredLLMProvider(LLMProvider):
    """Default safe fallback reporting unavailable LLM capability honestly."""

    def __init__(self, reason: str | None = None) -> None:
        self._reason = reason or (
            "No LLM provider is configured yet. Supply an approved Stage 2.1 LLM provider configuration "
            "via server-side environment variables to enable natural-language conversations."
        )

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="unconfigured",
            is_configured=False,
            supports_offline=False,
            model_name=None,
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        raise ProviderNotConfiguredError(self._reason)

    def generate_response(self, request: LLMGenerationRequest) -> str:
        raise ProviderNotConfiguredError(self._reason)
