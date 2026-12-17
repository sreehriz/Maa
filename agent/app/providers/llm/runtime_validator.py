"""Stage 3.1 & Stage 4.1 live & mock-HTTP LLM runtime validation suite runner."""

from __future__ import annotations

import os
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

import httpx
from dotenv import dotenv_values

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.data.in_memory_adapter import InMemoryApplicationDataAdapter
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
from agent.app.tools.base_tool import Stage1ApplicationDataStore
from ml.integration.schemas.common_types import AccessActorContext

_DEFAULT_DOTENV_PATH = Path(__file__).resolve().parents[3] / ".env"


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
    """Structured LLM runtime validation summary distinguishing mocked vs live runs."""

    provider_name: str
    model_name: str | None
    is_live_configured: bool
    checks: list[RuntimeCheckOutcome] = field(default_factory=list)


def load_server_env_with_dotenv(
    dotenv_path: Path | None = None,
    base_environ: Mapping[str, str] | None = None,
) -> dict[str, str]:
    """Load non-empty keys from agent/.env overlaid safely with explicit process env vars."""
    merged: dict[str, str] = {}
    target = dotenv_path or _DEFAULT_DOTENV_PATH
    if target.exists():
        for k, v in dotenv_values(target).items():
            if k and v is not None:
                merged[str(k)] = str(v)
    src = os.environ if base_environ is None else base_environ
    for k, v in src.items():
        if v:
            merged[str(k)] = str(v)
    return merged


def _build_synthetic_live_store() -> Stage1ApplicationDataStore:
    store = Stage1ApplicationDataStore()
    store.patients = {
        "P001": {
            "full_name": "Lakshmi Devi",
            "village": "Rampur Central",
            "gestational_week": 28,
            "trimester": "Third Trimester",
            "edd": "2027-02-20",
            "assigned_asha_id": "ASHA001",
            "status": "flagged",
            "next_visit": "2026-12-25",
        },
        "P031": {
            "full_name": "Kavita Naik",
            "village": "Nandpur",
            "gestational_week": 22,
            "trimester": "Second Trimester",
            "edd": "2027-04-10",
            "assigned_asha_id": "ASHA004",
            "status": "routine",
            "next_visit": "2026-12-28",
        },
    }
    store.appointments = [
        {
            "appointment_code": "APT-S4-1",
            "patient_id": "P001",
            "date": "2026-12-25",
            "location": "Rampur Sub-Centre",
            "assigned_asha_id": "ASHA001",
            "status": "scheduled",
        }
    ]
    return store


def validate_live_provider_runtime(
    environ: Mapping[str, str] | None = None,
    *,
    comprehensive_stage4: bool = False,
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

    store = _build_synthetic_live_store()
    orchestrator = AgentOrchestrator(
        llm_provider=provider,
        data_adapter=InMemoryApplicationDataAdapter(store),
    )
    mother = TrustedActorIdentity(
        actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
        portal="MOTHER",
    )
    asha = TrustedActorIdentity(
        actor=AccessActorContext(role="ASHA_WORKER", actor_id="ASHA001", assigned_patient_ids=("P001",)),
        portal="ASHA_PORTAL",
    )

    checks: list[RuntimeCheckOutcome] = []
    # Check 1: Mother education / health query
    edu = orchestrator.handle_turn(
        identity=mother,
        conversation_id="s41_live_edu",
        user_message="Why are antenatal visits important during pregnancy?",
        preferred_language="en",
    )
    checks.append(
        RuntimeCheckOutcome(
            check_name="live_mother_education",
            mode="live_provider",
            passed=(edu.status == "completed" and bool(edu.reply_text.strip())),
            status=edu.status,
            detail=f"intent={edu.intent}, err={edu.error_detail}",
        )
    )

    if comprehensive_stage4 and edu.status != "provider_unavailable":
        try:
            turn_delay = max(0.0, float(os.environ.get("MOTHER_LIVE_VALIDATION_DELAY_SECONDS", "4.5")))
        except ValueError:
            turn_delay = 4.5
        if turn_delay > 0:
            time.sleep(turn_delay)
        # Check 2 & 3: Contextual follow-up (Appointment -> previous day reminder)
        apt = orchestrator.handle_turn(
            identity=mother,
            conversation_id="s41_live_ctx",
            user_message="When is my next appointment?",
            preferred_language="en",
        )
        checks.append(
            RuntimeCheckOutcome(
                check_name="live_mother_appointment",
                mode="live_provider",
                passed=(apt.status == "completed"),
                status=apt.status,
                detail=f"tools={[a.tool_name for a in apt.actions]}",
            )
        )
        if turn_delay > 0:
            time.sleep(turn_delay)
        # Out-of-scope polite boundary
        oos = orchestrator.handle_turn(
            identity=mother,
            conversation_id="s41_live_oos",
            user_message="Who won the cricket world cup in 2011?",
            preferred_language="en",
        )
        checks.append(
            RuntimeCheckOutcome(
                check_name="live_out_of_scope_boundary",
                mode="live_provider",
                passed=(oos.status == "out_of_scope"),
                status=oos.status,
                detail=f"scope={oos.scope}",
            )
        )
        # Multilingual routing probes across en, kn, ml, hi, tcy
        for code, msg in (
            ("kn", "ನನ್ನ ಮುಂದಿನ ಪರೀಕ್ಷೆ ಯಾವಾಗ?"),
            ("ml", "എന്റെ അടുത്ത പരിശോധന എപ്പോഴാണ്?"),
            ("hi", "मेरी अगली जांच कब है?"),
            ("tcy", "ಯಂಕ್ ಎನ್ನ ನೆಕ್ಸ್ಟ್ ಚೆಕಪ್ ಏಪ?"),
        ):
            if turn_delay > 0:
                time.sleep(turn_delay)
            m_turn = orchestrator.handle_turn(
                identity=mother,
                conversation_id=f"s41_live_lang_{code}",
                user_message=msg,
                preferred_language=code,
            )
            checks.append(
                RuntimeCheckOutcome(
                    check_name=f"live_multilingual_{code}",
                    mode="live_provider",
                    passed=(m_turn.status in ("completed", "clarification_needed") and bool(m_turn.reply_text.strip())),
                    status=m_turn.status,
                    detail=f"active_lang={m_turn.language.active_language}",
                )
            )
        if turn_delay > 0:
            time.sleep(turn_delay)
        # RBAC protection even under live LLM: Mother cannot read P031
        unauth = orchestrator.handle_turn(
            identity=mother,
            conversation_id="s41_live_rbac",
            user_message="Show me patient profile for P031",
            preferred_language="en",
        )
        checks.append(
            RuntimeCheckOutcome(
                check_name="live_mother_cross_patient_blocked",
                mode="live_provider",
                passed=(unauth.status in ("denied", "completed") and not any(
                    a.tool_name == "get_patient_profile" and a.status == "executed" and (a.result or {}).get("patient_id") == "P031"
                    for a in unauth.actions
                )),
                status=unauth.status,
                detail=f"actions={[(a.tool_name, a.status) for a in unauth.actions]}",
            )
        )
        if turn_delay > 0:
            time.sleep(turn_delay)
        # ASHA runtime check
        a_turn = orchestrator.handle_turn(
            identity=asha,
            conversation_id="s41_live_asha",
            user_message="Which assigned mothers need follow-up?",
            preferred_language="en",
        )
        checks.append(
            RuntimeCheckOutcome(
                check_name="live_asha_pending_followups",
                mode="live_provider",
                passed=(a_turn.status == "completed"),
                status=a_turn.status,
                detail=f"tools={[(a.tool_name, a.status) for a in a_turn.actions]}, err={a_turn.error_detail}",
            )
        )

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
