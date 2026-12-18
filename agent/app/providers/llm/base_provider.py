"""Provider-independent LLM interface for structured NLU and response generation."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any, Mapping

from agent.app.providers.llm.prompt_safety import SYSTEM_PROMPT_VERSION


class ProviderNotConfiguredError(RuntimeError):
    """Raised when an external LLM provider has no configured credentials/runtime."""


class ProviderConfigurationError(ValueError):
    """Raised when an explicit LLM provider configuration is invalid or incomplete."""


class ProviderRequestError(RuntimeError):
    """Base error raised on provider network, timeout, auth, or malformed payload failures."""


class ProviderTimeoutError(ProviderRequestError):
    """Raised when an upstream LLM provider call times out."""


class ProviderRateLimitError(ProviderRequestError):
    """Raised when an upstream LLM provider rejects requests with rate limiting (HTTP 429)."""


class ProviderAuthError(ProviderRequestError):
    """Raised on upstream authentication/authorization errors (HTTP 401/403)."""


class ProviderNetworkError(ProviderRequestError):
    """Raised when an upstream LLM endpoint cannot be reached due to network failure."""


class ProviderContextLengthError(ProviderRequestError):
    """Raised when a conversation/prompt exceeds the provider context window."""


class ProviderResponseFormatError(ProviderRequestError):
    """Raised when an LLM returns empty, non-JSON, or schema-invalid output."""


@dataclass(frozen=True)
class LLMGenerationRequest:
    """Minimal redacted request passed to an LLM provider (excluding raw unnecessary PII)."""

    agent_type: str
    portal_role: str
    user_message: str
    preferred_language: str
    conversation_history: tuple[Mapping[str, str], ...] = ()
    available_tool_specs: tuple[Mapping[str, Any], ...] = ()
    retrieved_knowledge: tuple[Mapping[str, Any], ...] = ()
    tool_execution_results: tuple[Mapping[str, Any], ...] = ()
    system_policy: str = ""
    active_context: Mapping[str, Any] = field(default_factory=dict)
    prompt_version: str = SYSTEM_PROMPT_VERSION


@dataclass(frozen=True)
class LLMProviderCapabilities:
    """Declares LLM readiness and language metadata without leaking keys."""

    provider_name: str
    is_configured: bool
    supports_offline: bool
    supported_text_languages: tuple[str, ...] = ("en", "kn", "ml", "hi", "tcy")
    supports_mixed_language: bool = True
    model_name: str | None = None
    system_prompt_version: str = SYSTEM_PROMPT_VERSION


class LLMProvider(ABC):
    """Abstract interface implemented by Stage 2 cloud/local LLM adapters and Stage 1 mocks."""

    @abstractmethod
    def capabilities(self) -> LLMProviderCapabilities:
        """Return non-secret capability metadata for this LLM backend."""

    @abstractmethod
    def interpret_intent(
        self,
        request: LLMGenerationRequest,
    ) -> dict[str, Any]:
        """Return structured intent JSON payload matching StructuredIntent schema."""

    @abstractmethod
    def generate_response(
        self,
        request: LLMGenerationRequest,
    ) -> str:
        """Generate grounded natural-language reply after tool/knowledge execution."""

    def stream_response(
        self,
        request: LLMGenerationRequest,
    ) -> Iterator[str]:
        """Stream grounded response text deltas cleanly (default yields single full reply)."""
        reply = self.generate_response(request)
        if reply:
            yield reply


# Re-export cleanly at module tail so callers importing from Stage 1 path keep working.
from agent.app.providers.llm.null_provider import NullUnconfiguredLLMProvider  # noqa: E402

__all__ = [
    "LLMGenerationRequest",
    "LLMProvider",
    "LLMProviderCapabilities",
    "NullUnconfiguredLLMProvider",
    "ProviderAuthError",
    "ProviderConfigurationError",
    "ProviderContextLengthError",
    "ProviderNetworkError",
    "ProviderNotConfiguredError",
    "ProviderRateLimitError",
    "ProviderRequestError",
    "ProviderResponseFormatError",
    "ProviderTimeoutError",
]
