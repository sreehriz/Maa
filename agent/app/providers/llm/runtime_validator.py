"""Stage 3.1 live & mock-HTTP LLM runtime validation suite runner."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any, Mapping

import httpx

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    ProviderAuthError,
    ProviderContextLengthError,
    ProviderNetworkError,
    ProviderNotConfiguredError,
    ProviderRateLimitError,
    ProviderResponseFormatError,
    ProviderTimeoutError,
)
from agent.app.providers.llm.null_provider import NullUnconfiguredLLMProvider
from agent.app.providers.llm.openai_compatible_provider import (
    OpenAICompatibleLLMProvider,
    OpenAICompatibleProviderConfig,
)
from agent.app.providers.llm.provider_factory import create_llm_provider_from_env
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


@dataclass(frozen=True)
class RuntimeCheckOutcome:
    """Result record for one provider or orchestrator runtime check."""

    check_name: str
    mode: str  # "mocked_transport" | "live_provider"
    passed: bool
    status: str
    detail: str = ""


@dataclass
class RuntimeValidationReport:
    """Structured Stage 3.1 validation summary distinguishing mocked vs live runs."""

    provider_name: str
    model_name: str | None
    is_live_configured: bool
    checks: list[RuntimeCheckOutcome] = field(default_factory=list)


def validate_live_provider_runtime(
    environ: Mapping[str, str] | None = None,
) -> RuntimeValidationReport:
    """Run live validation strictly when provider is configured AND live flag is enabled."""
    env = os.environ if environ is None else environ
    provider = create_llm_provider_from_env(env)
    caps = provider.capabilities()

    live_flag = env.get("MOTHER_LLM_LIVE_TEST_ENABLED", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )
    if isinstance(provider, NullUnconfiguredLLMProvider) or not caps.is_configured:
        return RuntimeValidationReport(
            provider_name=caps.provider_name,
            model_name=caps.model_name,
            is_live_configured=False,
            checks=[
                RuntimeCheckOutcome(
                    check_name="provider_configuration",
                    mode="live_provider",
                    passed=True,
                    status="provider_not_configured",
                    detail="No external LLM API key configured; NullUnconfiguredLLMProvider remains active cleanly.",
                )
            ],
        )

    if not live_flag:
        return RuntimeValidationReport(
            provider_name=caps.provider_name,
            model_name=caps.model_name,
            is_live_configured=True,
            checks=[
                RuntimeCheckOutcome(
                    check_name="live_test_gate",
                    mode="live_provider",
                    passed=True,
                    status="skipped_by_flag",
                    detail="Provider configured, but MOTHER_LLM_LIVE_TEST_ENABLED is false.",
                )
            ],
        )

    orchestrator = AgentOrchestrator(llm_provider=provider)
    mother = TrustedActorIdentity(
        actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
        portal="MOTHER",
    )
    mother_turn = orchestrator.handle_turn(
        identity=mother,
        conversation_id="stage3_1_live_mother",
        user_message="Explain why regular antenatal visits matter.",
        preferred_language="en",
    )
    checks = [
        RuntimeCheckOutcome(
            check_name="live_mother_orchestrator_turn",
            mode="live_provider",
            passed=mother_turn.status == "completed" and bool(mother_turn.reply_text.strip()),
            status=mother_turn.status,
            detail=f"intent={mother_turn.intent}",
        )
    ]
    return RuntimeValidationReport(
        provider_name=caps.provider_name,
        model_name=caps.model_name,
        is_live_configured=True,
        checks=checks,
    )


def build_mocked_stage31_provider_suite(
    handler: Any,
    *,
    max_retries: int = 1,
) -> OpenAICompatibleLLMProvider:
    """Construct OpenAICompatibleLLMProvider backed by deterministic httpx.MockTransport."""
    client = httpx.Client(transport=httpx.MockTransport(handler))
    cfg = OpenAICompatibleProviderConfig(
        provider_name="gemini",
        base_url="https://generativelanguage.googleapis.com/v1beta/openai",
        model_name="gemini-2.5-flash",
        api_key="mock-key-never-real",
        max_retries=max_retries,
        retry_backoff_seconds=0.0,
    )
    return OpenAICompatibleLLMProvider(cfg, http_client=client)
