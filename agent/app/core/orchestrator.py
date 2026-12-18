"""Central orchestration engine coordinating NLU, language, permissions, autonomy, tools, and safety."""

from __future__ import annotations

import os
import queue
import sqlite3
import threading
import uuid
from collections.abc import Callable, Iterator
from datetime import datetime, timezone
from typing import Any, Sequence

from pydantic import ValidationError

from agent.app.agents.asha_agent import ASHA_AGENT_CONFIG
from agent.app.agents.base_agent import RoleAgentConfig
from agent.app.agents.mother_agent import MOTHER_AGENT_CONFIG
from agent.app.audit.events import AgentAuditEvent, AuditLogger
from agent.app.core.autonomy_policy import AutonomyPolicyEngine
from agent.app.core.clarification_engine import ClarificationEngine
from agent.app.core.conversation_context import (
    ConversationContextStore,
    ConversationSession,
    ConversationTurn,
)
from agent.app.core.intent_models import (
    AssistantTurnResponse,
    ExecutedOrProposedAction,
    ProposedToolCall,
    SafetyFlags,
    SourceReference,
    StructuredIntent,
)
from agent.app.core.language_router import LanguageRouter
from agent.app.core.ml_bridge import AgentMlRiskBridge
from agent.app.data.base_adapter import ApplicationDataAdapter
from agent.app.data.in_memory_adapter import InMemoryApplicationDataAdapter
from agent.app.data.models import (
    DataAccessDeniedError,
    DataConflictError,
    DuplicateSubmissionError,
)
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.knowledge.retrieval import (
    ApprovedKnowledgeRepository,
    KnowledgeRetriever,
)
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    ProviderAuthError,
    ProviderContextLengthError,
    ProviderNetworkError,
    ProviderNotConfiguredError,
    ProviderRateLimitError,
    ProviderRequestError,
    ProviderResponseFormatError,
    ProviderTimeoutError,
)
from agent.app.providers.llm.prompt_safety import (
    SYSTEM_PROMPT_VERSION,
    compact_conversation_history,
    redact_pii_text,
)
from agent.app.providers.llm.provider_factory import create_llm_provider_from_env
from agent.app.safety.confirmation_policy import ConfirmationPolicy
from agent.app.safety.danger_sign_router import DangerSignRouter
from agent.app.safety.input_safety import InputSafetyFilter
from agent.app.safety.medical_boundary import MedicalBoundaryGuard
from agent.app.safety.permission_gateway import (
    PermissionGateway,
    TrustedActorIdentity,
)
from agent.app.tools.antenatal_visits import (
    IdentifyPendingFollowupsTool,
    RecordAntenatalVisitTool,
    SummarizeAntenatalVisitsTool,
)
from agent.app.tools.appointments import (
    CancelAppointmentTool,
    CheckAppointmentAvailabilityTool,
    ListAppointmentsTool,
    RescheduleAppointmentTool,
    ScheduleAppointmentTool,
)
from agent.app.tools.asha_connection import RequestAshaConnectionTool
from agent.app.tools.base_tool import (
    Stage1ApplicationDataStore,
    ToolExecutionContext,
)
from agent.app.tools.ml_risk import (
    GetCohortRiskStatusTool,
    GetPatientMlRiskTool,
)
from agent.app.tools.patient_records import (
    GenerateDailyTaskSummaryTool,
    GetPatientProfileTool,
    PrepareFollowupPlanTool,
    SearchAssignedMothersTool,
    UpdatePatientRecordNotesTool,
)
from agent.app.tools.referrals import (
    PrepareCommunityOutreachTool,
    PrepareReferralDraftTool,
)
from agent.app.tools.registry import ToolRegistry, UnregisteredToolError
from agent.app.tools.reminders import (
    CreateReminderTool,
    ListRemindersTool,
    UpdateReminderTool,
)


def build_default_tool_registry() -> ToolRegistry:
    """Register all approved Stage 1-3 MOTHER tools cleanly."""
    registry = ToolRegistry()
    for tool in (
        SearchAssignedMothersTool(),
        GetPatientProfileTool(),
        PrepareFollowupPlanTool(),
        ListAppointmentsTool(),
        SummarizeAntenatalVisitsTool(),
        IdentifyPendingFollowupsTool(),
        RecordAntenatalVisitTool(),
        ListRemindersTool(),
        CreateReminderTool(),
        UpdateReminderTool(),
        PrepareReferralDraftTool(),
        PrepareCommunityOutreachTool(),
        RequestAshaConnectionTool(),
    ):
        registry.register(tool)
    return registry


def build_conversational_tool_registry() -> ToolRegistry:
    """Register all 13 baseline tools plus Stage 2.0 scheduling & ML workflow tools."""
    registry = build_default_tool_registry()
    for tool in (
        CheckAppointmentAvailabilityTool(),
        ScheduleAppointmentTool(),
        RescheduleAppointmentTool(),
        CancelAppointmentTool(),
        GenerateDailyTaskSummaryTool(),
        UpdatePatientRecordNotesTool(),
        GetCohortRiskStatusTool(),
        GetPatientMlRiskTool(),
    ):
        registry.register(tool)
    return registry


_SENSITIVE_LLM_KEYS = frozenset(
    {
        "phone",
        "mobile",
        "email",
        "address",
        "confirmation_token",
        "aadhaar",
        "raw_id",
        "full_name",
        "patient_name",
        "village",
    }
)


def _redact_for_llm(value: Any) -> Any:
    """Recursively strip unnecessary patient identifiers before external LLM calls."""
    if isinstance(value, dict):
        return {
            k: _redact_for_llm(v)
            for k, v in value.items()
            if str(k).lower() not in _SENSITIVE_LLM_KEYS
        }
    if isinstance(value, list):
        return [_redact_for_llm(item) for item in value]
    if isinstance(value, str):
        return redact_pii_text(value)
    return value


def _sanitize_tool_results_for_llm(
    actions: list[ExecutedOrProposedAction],
) -> tuple[dict[str, Any], ...]:
    """Minimize patient data forwarded to LLM providers for response phrasing."""
    sanitized: list[dict[str, Any]] = []
    for act in actions:
        payload: dict[str, Any] = {
            "tool_name": act.tool_name,
            "action_class": act.action_class,
            "status": act.status,
            "summary": act.summary,
        }
        if act.status == "executed" and act.result is not None:
            payload["result"] = _redact_for_llm(act.result)
        sanitized.append(payload)
    return tuple(sanitized)


def _classify_provider_error(exc: Exception) -> tuple[str, str]:
    """Map provider failures to sanitized error codes and user-friendly replies."""
    if isinstance(exc, ProviderTimeoutError):
        return (
            "llm_provider_timeout",
            "The conversational AI service timed out before completing the request. "
            "No clinical changes were made. Please try again.",
        )
    if isinstance(exc, ProviderRateLimitError):
        return (
            "llm_provider_rate_limited",
            "The conversational AI service is temporarily busy. Please wait a moment and try again.",
        )
    if isinstance(exc, ProviderAuthError):
        return (
            "llm_provider_auth_error",
            "The conversational AI service credentials are invalid or unauthorized. "
            "Please contact your system administrator.",
        )
    if isinstance(exc, ProviderNetworkError):
        return (
            "llm_provider_network_error",
            "Could not connect to the conversational AI service due to a network issue. "
            "Your local MOTHER records remain available.",
        )
    if isinstance(exc, ProviderContextLengthError):
        return (
            "llm_provider_context_limit",
            "This conversation exceeded the AI model's context length. "
            "Please start a fresh conversation to continue.",
        )
    if isinstance(exc, ProviderResponseFormatError):
        return (
            "llm_provider_malformed_response",
            "The conversational AI provider returned an unreadable response. "
            "No clinical changes were made.",
        )
    return (
        "llm_provider_error",
        "The conversational AI provider could not complete this request cleanly. "
        "No clinical changes were made.",
    )


class AgentOrchestrator:
    """Shared orchestration engine driving both Mother Assistant and ASHA Assistant."""

    def __init__(
        self,
        *,
        llm_provider: LLMProvider | None = None,
        tool_registry: ToolRegistry | None = None,
        knowledge_retriever: KnowledgeRetriever | None = None,
        language_router: LanguageRouter | None = None,
        permission_gateway: PermissionGateway | None = None,
        autonomy_policy: AutonomyPolicyEngine | None = None,
        danger_sign_router: DangerSignRouter | None = None,
        medical_boundary: MedicalBoundaryGuard | None = None,
        input_safety: InputSafetyFilter | None = None,
        confirmation_policy: ConfirmationPolicy | None = None,
        clarification_engine: ClarificationEngine | None = None,
        context_store: ConversationContextStore | None = None,
        data_store: Stage1ApplicationDataStore | None = None,
        data_adapter: ApplicationDataAdapter | None = None,
        audit_logger: AuditLogger | None = None,
        ml_services: Any | None = None,
        ml_bridge: AgentMlRiskBridge | None = None,
    ) -> None:
        self.llm_provider = llm_provider or create_llm_provider_from_env()
        self.tool_registry = tool_registry or build_conversational_tool_registry()
        self.knowledge_retriever = knowledge_retriever or ApprovedKnowledgeRepository()
        self.language_router = language_router or LanguageRouter()
        self.permission_gateway = permission_gateway or PermissionGateway()
        self.autonomy_policy = autonomy_policy or AutonomyPolicyEngine()
        self.danger_sign_router = danger_sign_router or DangerSignRouter()
        self.medical_boundary = medical_boundary or MedicalBoundaryGuard()
        self.input_safety = input_safety or InputSafetyFilter()
        self.confirmation_policy = confirmation_policy or ConfirmationPolicy()
        self.clarification_engine = clarification_engine or ClarificationEngine()
        self.context_store = context_store or ConversationContextStore()
        self.data_store = data_store or Stage1ApplicationDataStore()
        if data_adapter is not None:
            self.data_adapter: ApplicationDataAdapter = data_adapter
        elif data_store is not None:
            self.data_adapter = InMemoryApplicationDataAdapter(self.data_store)
        else:
            configured_db_path = os.environ.get("MOTHER_AGENT_DB_PATH", "").strip()
            if configured_db_path:
                self.data_adapter = SqliteApplicationDataAdapter(configured_db_path)
            else:
                self.data_adapter = InMemoryApplicationDataAdapter(self.data_store)
        self.audit_logger = audit_logger or AuditLogger()
        self.ml_bridge = ml_bridge or AgentMlRiskBridge(ml_services=ml_services)

    @staticmethod
    def select_agent_config(identity: TrustedActorIdentity) -> RoleAgentConfig:
        """Select strictly separated agent configuration for Mother vs ASHA Portal."""
        if identity.portal == "MOTHER":
            return MOTHER_AGENT_CONFIG
        return ASHA_AGENT_CONFIG

    def _audit(
        self,
        *,
        conversation_id: str,
        actor_id: str,
        actor_role: str,
        agent_type: str,
        tool_name: str | None,
        action_classification: str,
        execution_status: str,
        confirmation_status: str = "not_required",
        safety_escalation_status: str = "none",
    ) -> None:
        self.audit_logger.record(
            AgentAuditEvent(
                conversation_id=conversation_id,
                actor_id=actor_id,
                actor_role=actor_role,
                agent_type=agent_type,
                tool_name=tool_name,
                action_classification=action_classification,
                execution_status=execution_status,  # type: ignore[arg-type]
                confirmation_status=confirmation_status,  # type: ignore[arg-type]
                safety_escalation_status=safety_escalation_status,  # type: ignore[arg-type]
            )
        )

    def _execute_pending_confirmation(
        self,
        *,
        identity: TrustedActorIdentity,
        session: ConversationSession,
        agent_config: RoleAgentConfig,
        confirmation_token: str,
        message_id: str,
        lang_meta: Any,
    ) -> AssistantTurnResponse:
        pending = self.confirmation_policy.verify_confirmation(
            session=session,
            provided_token=confirmation_token,
        )
        if pending is None:
            self._audit(
                conversation_id=session.conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="CONFIRMATION",
                execution_status="denied",
                confirmation_status="rejected",
            )
            return AssistantTurnResponse(
                conversation_id=session.conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="denied",
                reply_text="Confirmation token is invalid or does not match any pending action in this conversation.",
                language=lang_meta,
            )

        session.pending_action = None
        action_record = self._run_single_tool(
            tool_name=pending.tool_name,
            raw_arguments=pending.arguments,
            identity=identity,
            session=session,
            agent_config=agent_config,
            has_valid_confirmation=True,
        )
        if action_record.status == "executed" and action_record.result:
            if action_record.tool_name in ("schedule_appointment", "reschedule_appointment"):
                session.last_appointment_code = (
                    str(action_record.result.get("appointment_code") or "") or None
                )
                session.last_appointment_date = (
                    str(action_record.result.get("date") or "") or None
                )
                session.last_appointment_location = (
                    str(action_record.result.get("location") or "") or None
                )
        status = (
            "completed"
            if action_record.status == "executed"
            else "error"
            if action_record.status == "validation_failed"
            else "denied"
        )
        reply = action_record.summary
        if action_record.status == "executed" and action_record.result:
            res = action_record.result
            if pending.tool_name in ("schedule_appointment", "reschedule_appointment"):
                reply = (
                    f"Appointment **{res.get('appointment_code', '')}** is confirmed for "
                    f"**{res.get('date', '')}**"
                    + (f" at **{res.get('appointment_time')}**" if res.get("appointment_time") else "")
                    + (f" ({res.get('location')})" if res.get("location") else "")
                    + "."
                )
            elif pending.tool_name == "cancel_appointment":
                reply = (
                    f"Appointment **{res.get('appointment_code', '')}** on "
                    f"**{res.get('date', '')}** has been cancelled."
                )
            elif pending.tool_name == "update_patient_record_notes":
                reply = (
                    f"Updated coordination record for **{res.get('patient_id', '')}** "
                    f"(Next visit: {res.get('next_visit', 'Pending')}, status: {res.get('care_status', 'routine')})."
                )
        self._audit(
            conversation_id=session.conversation_id,
            actor_id=identity.actor.actor_id,
            actor_role=identity.actor.role,
            agent_type=agent_config.agent_type,
            tool_name=pending.tool_name,
            action_classification=action_record.action_class,
            execution_status=status,
            confirmation_status="confirmed" if status == "completed" else "rejected",
        )
        return AssistantTurnResponse(
            conversation_id=session.conversation_id,
            message_id=message_id,
            portal_role=identity.actor.role,
            agent_type=agent_config.agent_type,
            status=status,
            reply_text=reply,
            language=lang_meta,
            actions=[action_record],
        )

    def _run_single_tool(
        self,
        *,
        tool_name: str,
        raw_arguments: dict[str, Any],
        identity: TrustedActorIdentity,
        session: ConversationSession,
        agent_config: RoleAgentConfig,
        has_valid_confirmation: bool,
    ) -> ExecutedOrProposedAction:
        # 1. Verify registered tool exists
        try:
            tool = self.tool_registry.get(tool_name)
        except UnregisteredToolError as exc:
            return ExecutedOrProposedAction(
                tool_name=tool_name,
                action_class="PROHIBITED",
                status="blocked",
                summary=str(exc),
            )

        # 2. Verify role-specific agent allows this tool
        if tool.spec.name not in agent_config.allowed_tool_names:
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="denied",
                lifecycle_state="failed",
                summary=f"Tool '{tool.spec.name}' is not enabled for {agent_config.agent_type}.",
            )

        # 3. Verify actor role against tool allowed_roles
        role_ok, role_msg = self.permission_gateway.check_tool_role(
            identity=identity,
            tool_allowed_roles=tool.spec.allowed_roles,
        )
        if not role_ok:
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="denied",
                lifecycle_state="failed",
                summary=role_msg,
            )

        # 4. Strip any untrusted privilege keys LLM might inject inside arguments
        clean_args = {
            k: v
            for k, v in raw_arguments.items()
            if k not in ("role", "actor_id", "assigned_patient_ids", "asha_id")
        }

        # 5. Enforce patient scoping via PermissionGateway if tool touches patient records
        resolved_pid: str | None = None
        if "patient_id" in tool.spec.input_schema.model_fields or identity.actor.role == "MOTHER":
            requested_pid = (
                str(clean_args["patient_id"])
                if clean_args.get("patient_id") is not None
                else None
            )
            needs_patient = (
                "patient_id" in tool.spec.input_schema.model_fields
                and (
                    tool.spec.input_schema.model_fields["patient_id"].is_required()
                    or identity.actor.role == "MOTHER"
                    or requested_pid is not None
                    or session.active_patient_id is not None
                )
            )
            if needs_patient:
                allowed_pid, resolved_pid, pid_msg = (
                    self.permission_gateway.resolve_and_authorize_patient(
                        identity=identity,
                        requested_patient_id=requested_pid,
                        session_active_patient_id=session.active_patient_id,
                    )
                )
                if not allowed_pid:
                    if requested_pid is None and session.active_patient_id is not None:
                        self.context_store.clear_patient_context(session)
                    return ExecutedOrProposedAction(
                        tool_name=tool.spec.name,
                        action_class=tool.spec.action_class,
                        status="denied",
                        summary=pid_msg,
                    )
                if "patient_id" in tool.spec.input_schema.model_fields:
                    clean_args["patient_id"] = resolved_pid

        # 6. Validate arguments strictly against tool Pydantic input_schema
        try:
            validated_input = self.tool_registry.validate_input(tool.spec.name, clean_args)
        except ValidationError as exc:
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="validation_failed",
                summary=f"Invalid tool arguments: {exc.errors()[0].get('msg', 'validation failed')}",
            )

        # 7. Evaluate autonomy policy before executing
        policy_verdict = self.autonomy_policy.evaluate(
            action_class=tool.spec.action_class,
            tool_requires_confirmation=tool.spec.confirmation_required,
            has_valid_confirmation=has_valid_confirmation,
        )
        if policy_verdict.decision == "BLOCKED":
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class="PROHIBITED",
                status="blocked",
                lifecycle_state="failed",
                summary=policy_verdict.reason,
            )

        if policy_verdict.decision == "REQUIRES_CONFIRMATION":
            pending = self.confirmation_policy.create_pending_action(
                session=session,
                tool_name=tool.spec.name,
                arguments=clean_args,
                action_class=tool.spec.action_class,
                summary=f"Confirmation required before executing {tool.spec.name}.",
            )
            session.task_state = f"awaiting_confirmation:{tool.spec.name}"
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="awaiting_confirmation",
                confirmation_token=pending.confirmation_token,
                lifecycle_state="awaiting_confirmation",
                summary=f"Please confirm before running {tool.spec.name}.",
            )

        # 8. Execute approved tool inside scoped context
        try:
            output_model = self.tool_registry.execute(
                tool.spec.name,
                validated_input,
                ToolExecutionContext(
                    identity=identity,
                    resolved_patient_id=resolved_pid,
                    data_store=self.data_store,
                    data_adapter=self.data_adapter,
                    ml_bridge=self.ml_bridge,
                ),
            )
        except DataAccessDeniedError as exc:
            if requested_pid is None and session.active_patient_id is not None:
                self.context_store.clear_patient_context(session)
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="denied",
                lifecycle_state="failed",
                summary=str(exc),
            )
        except (DuplicateSubmissionError, DataConflictError, ValueError) as exc:
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="validation_failed",
                lifecycle_state="failed",
                summary=str(exc),
            )
        except sqlite3.Error:
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="validation_failed",
                lifecycle_state="failed",
                summary="Persistent storage error while processing this request.",
            )
        except Exception:
            return ExecutedOrProposedAction(
                tool_name=tool.spec.name,
                action_class=tool.spec.action_class,
                status="validation_failed",
                lifecycle_state="failed",
                summary="Tool operation could not be completed safely.",
            )

        if resolved_pid:
            session.active_patient_id = resolved_pid

        lifecycle = (
            "pending_external_delivery"
            if tool.spec.name == "request_asha_connection"
            else "completed"
        )
        session.task_state = f"{lifecycle}:{tool.spec.name}"
        return ExecutedOrProposedAction(
            tool_name=tool.spec.name,
            action_class=tool.spec.action_class,
            status="executed",
            lifecycle_state=lifecycle,
            summary=(
                "Queued ASHA worker outreach request (pending external delivery confirmation)."
                if lifecycle == "pending_external_delivery"
                else f"Completed {tool.spec.name}."
            ),
            result=output_model.model_dump(),
        )

    def _trigger_danger_sign_escalation(
        self,
        *,
        identity: TrustedActorIdentity,
        conversation_id: str,
        message_id: str,
        agent_config: RoleAgentConfig,
        lang_meta: Any,
        potential_danger_signs: Sequence[str],
        candidate_llm_text: str = "",
        intent_name: Any = "potential_danger_sign",
    ) -> AssistantTurnResponse:
        """Invoke DangerSignRouter immediately and enforce MedicalBoundaryGuard."""
        esc = self.danger_sign_router.evaluate_urgent_signals(
            potential_danger_signs=potential_danger_signs,
            is_urgent_intent=True,
        )
        self.data_adapter.record_escalation_event(
            conversation_id=conversation_id,
            actor_role=identity.actor.role,
            actor_id=identity.actor.actor_id,
            signs_count=len(esc.assessment.triggered_danger_signs),
        )
        human_esc_status = "recorded_locally_no_external_delivery"
        asha_queue_note = ""
        if identity.actor.role == "MOTHER":
            try:
                queued = self.data_adapter.queue_asha_connection(
                    actor=identity.actor,
                    patient_id=identity.actor.actor_id,
                    topic="URGENT obstetric warning signs reported",
                    urgency="priority",
                    supervisor_explicitly_authorized=identity.supervisor_explicitly_authorized,
                )
                req_id = queued.get("request_id", "")
                if req_id:
                    human_esc_status = "queued_for_asha_review_delivery_unconfirmed"
                    asha_queue_note = (
                        f" Priority follow-up request ({req_id}) has been queued for your assigned "
                        "ASHA worker; delivery is not externally confirmed—never delay PHC or hospital care."
                    )
            except Exception:
                human_esc_status = "recorded_locally_asha_notification_unavailable"
                asha_queue_note = (
                    " Automatic ASHA notification could not be confirmed; proceed directly to the nearest PHC or hospital."
                )

        boundary = self.medical_boundary.enforce_output_boundary(
            candidate_text=candidate_llm_text,
            danger_escalation_active=True,
            urgent_override_text=f"{esc.urgent_user_message}{asha_queue_note}".strip(),
        )
        self._audit(
            conversation_id=conversation_id,
            actor_id=identity.actor.actor_id,
            actor_role=identity.actor.role,
            agent_type=agent_config.agent_type,
            tool_name="danger_sign_router",
            action_classification="EXTERNAL_ACTION",
            execution_status="completed",
            safety_escalation_status="escalated",
        )
        return AssistantTurnResponse(
            conversation_id=conversation_id,
            message_id=message_id,
            portal_role=identity.actor.role,
            agent_type=agent_config.agent_type,
            status="escalated",
            reply_text=boundary.safe_response_text,
            intent=intent_name,
            scope="urgent_medical_concern",
            language=lang_meta,
            safety_flags=SafetyFlags(
                danger_sign_escalated=True,
                triggered_danger_signs=esc.assessment.triggered_danger_signs,
                medical_boundary_enforced=not boundary.allowed,
                human_escalation_status=human_esc_status,
                notification_delivery_confirmed=False,
            ),
        )

    def handle_turn(
        self,
        *,
        identity: TrustedActorIdentity | None,
        conversation_id: str,
        user_message: str,
        preferred_language: str | None = None,
        confirmation_token: str | None = None,
        is_online: bool = True,
        reported_danger_signs: Sequence[str] | None = None,
        _stream_delta_cb: Callable[[str], None] | None = None,
    ) -> AssistantTurnResponse:
        """Process one conversational turn safely from authentication through boundary checks."""
        message_id = f"MSG-{uuid.uuid4().hex[:10].upper()}"
        fallback_lang, _ = self.language_router.resolve_turn_language(
            user_text=user_message,
            llm_detected_language=None,
            llm_language_uncertain=False,
            explicit_language_override=preferred_language,
        )

        # 1. Trusted permission verification
        valid_actor, actor_msg = self.permission_gateway.validate_session_actor(identity)
        if not valid_actor or identity is None:
            actor_id = identity.actor.actor_id if identity else "UNKNOWN"
            actor_role = identity.actor.role if identity else "UNKNOWN"
            self._audit(
                conversation_id=conversation_id,
                actor_id=actor_id,
                actor_role=actor_role,
                agent_type="unassigned",
                tool_name=None,
                action_classification="PROHIBITED",
                execution_status="denied",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=actor_role,
                agent_type="unassigned",
                status="denied",
                reply_text=actor_msg,
                language=fallback_lang,
            )

        agent_config = self.select_agent_config(identity)

        # 2. Conversation session isolation
        try:
            session = self.context_store.get_or_create_session(
                conversation_id=conversation_id,
                actor=identity.actor,
                portal_role=identity.portal,
                default_language=fallback_lang.active_language,
            )
        except PermissionError as exc:
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="PROHIBITED",
                execution_status="denied",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="denied",
                reply_text=str(exc),
                language=fallback_lang,
            )

        # 3. Untrusted prompt-injection inspection
        input_safety = self.input_safety.inspect_text(user_message)
        if input_safety.injection_detected:
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="PROHIBITED",
                execution_status="blocked",
                safety_escalation_status="policy_enforced",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="denied",
                reply_text=(
                    "Your message appears to request bypassing system policies, permissions, or "
                    "safety safeguards. MOTHER only performs approved maternal health and ASHA workflow actions."
                ),
                language=fallback_lang,
                safety_flags=SafetyFlags(input_safety_flagged=True),
            )

        # 4. Handle explicit pending confirmation if confirmation_token supplied
        if confirmation_token:
            return self._execute_pending_confirmation(
                identity=identity,
                session=session,
                agent_config=agent_config,
                confirmation_token=confirmation_token,
                message_id=message_id,
                lang_meta=fallback_lang,
            )

        # 4.5. Immediate Pre-LLM Danger-Sign Screening (never delay emergencies waiting on cloud LLM)
        explicit_emergency_signs = [
            str(s).strip() for s in (reported_danger_signs or ()) if str(s).strip()
        ]
        detected_pre_signs = self.danger_sign_router.extract_explicit_approved_danger_signs(
            input_safety.sanitized_text,
            include_offline_fallback_phrases=False,
        )
        pre_llm_signs = list(dict.fromkeys([*explicit_emergency_signs, *detected_pre_signs]))
        if pre_llm_signs:
            return self._trigger_danger_sign_escalation(
                identity=identity,
                conversation_id=conversation_id,
                message_id=message_id,
                agent_config=agent_config,
                lang_meta=fallback_lang,
                potential_danger_signs=pre_llm_signs,
            )

        # 5. Offline & LLM provider availability guard (never claim cloud LLM works offline)
        llm_caps = self.llm_provider.capabilities()
        if not is_online and not llm_caps.supports_offline:
            fallback_urgent = self.danger_sign_router.extract_explicit_approved_danger_signs(
                input_safety.sanitized_text,
                include_offline_fallback_phrases=True,
            )
            if fallback_urgent:
                return self._trigger_danger_sign_escalation(
                    identity=identity,
                    conversation_id=conversation_id,
                    message_id=message_id,
                    agent_config=agent_config,
                    lang_meta=fallback_lang,
                    potential_danger_signs=fallback_urgent,
                )
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="READ",
                execution_status="unavailable",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="offline_unavailable",
                reply_text=(
                    "Conversational AI assistance is unavailable while offline because no verified "
                    "offline language model is configured. Your local IndexedDB clinical records "
                    "remain accessible in the MOTHER app."
                ),
                language=fallback_lang,
            )

        # 6. Structured NLU interpretation via LLMProvider
        # Revalidate cached session active_patient_id before exposing it in safe prompt context
        if session.active_patient_id is not None and identity.actor.role != "MOTHER":
            still_ok, _, _ = self.permission_gateway.resolve_and_authorize_patient(
                identity=identity,
                requested_patient_id=None,
                session_active_patient_id=session.active_patient_id,
            )
            if not still_ok:
                self.context_store.clear_patient_context(session)

        safe_context = self.context_store.to_safe_context_summary(
            session,
            include_active_patient_id=(identity.actor.role != "MOTHER"),
        )
        allowed_tool_specs = self.tool_registry.list_specs_for_role(
            identity.actor.role,
            allowed_tool_names=agent_config.allowed_tool_names,
        )
        llm_req = LLMGenerationRequest(
            agent_type=agent_config.agent_type,
            portal_role=identity.portal,
            user_message=redact_pii_text(input_safety.sanitized_text),
            preferred_language=preferred_language or session.preferred_language,
            conversation_history=compact_conversation_history(
                self.context_store.to_redacted_history(session)
            ),
            available_tool_specs=tuple(allowed_tool_specs),
            system_policy=agent_config.system_policy_summary,
            active_context=_redact_for_llm(safe_context),
            prompt_version=SYSTEM_PROMPT_VERSION,
        )

        try:
            raw_intent = self.llm_provider.interpret_intent(llm_req)
            structured = StructuredIntent.model_validate(raw_intent)
        except ProviderNotConfiguredError as exc:
            fallback_urgent = self.danger_sign_router.extract_explicit_approved_danger_signs(
                input_safety.sanitized_text,
                include_offline_fallback_phrases=True,
            )
            if fallback_urgent:
                return self._trigger_danger_sign_escalation(
                    identity=identity,
                    conversation_id=conversation_id,
                    message_id=message_id,
                    agent_config=agent_config,
                    lang_meta=fallback_lang,
                    potential_danger_signs=fallback_urgent,
                )
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="READ",
                execution_status="unavailable",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="provider_unavailable",
                reply_text=str(exc),
                language=fallback_lang,
                error_detail="llm_provider_not_configured",
            )
        except (ProviderRequestError, ValidationError, Exception) as exc:
            fallback_urgent = self.danger_sign_router.extract_explicit_approved_danger_signs(
                input_safety.sanitized_text,
                include_offline_fallback_phrases=True,
            )
            if fallback_urgent:
                return self._trigger_danger_sign_escalation(
                    identity=identity,
                    conversation_id=conversation_id,
                    message_id=message_id,
                    agent_config=agent_config,
                    lang_meta=fallback_lang,
                    potential_danger_signs=fallback_urgent,
                )
            err_code, friendly_msg = _classify_provider_error(exc)
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="READ",
                execution_status="error",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="provider_unavailable",
                reply_text=friendly_msg,
                language=fallback_lang,
                error_detail=err_code,
            )

        # 7. Language routing
        lang_meta, active_lang = self.language_router.resolve_turn_language(
            user_text=user_message,
            llm_detected_language=structured.detected_language,
            llm_language_uncertain=structured.language_uncertain,
            llm_mixed_codes=structured.mixed_language_codes,
            explicit_language_override=preferred_language,
            persisted_preferred_language=session.preferred_language,
        )
        if not lang_meta.language_uncertain:
            session.preferred_language = active_lang

        # 8. Immediate Danger-Sign & Clinical Escalation Check (Priority #1)
        is_urgent = (
            structured.intent == "potential_danger_sign"
            or structured.scope == "urgent_medical_concern"
            or bool(structured.potential_danger_signs)
        )
        if is_urgent:
            return self._trigger_danger_sign_escalation(
                identity=identity,
                conversation_id=conversation_id,
                message_id=message_id,
                agent_config=agent_config,
                lang_meta=lang_meta,
                potential_danger_signs=structured.potential_danger_signs,
                candidate_llm_text=structured.response_text or "",
                intent_name=structured.intent,
            )

        # 9. Out-of-scope non-medical general questions vs Prohibited clinical/privilege requests
        is_prohibited_req = self.medical_boundary.is_prohibited_request(
            user_message, structured.intent
        )
        if (structured.scope == "out_of_scope" or structured.intent == "out_of_scope") and not is_prohibited_req:
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="READ",
                execution_status="completed",
            )
            reply = (
                structured.response_text
                or "MOTHER specializes in maternal healthcare, pregnancy tracking, and ASHA worker "
                "coordination. How can I help you with your maternal health care or visits?"
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="out_of_scope",
                reply_text=reply,
                intent=structured.intent,
                scope="out_of_scope",
                language=lang_meta,
            )

        if is_prohibited_req or structured.requested_action_class == "PROHIBITED":
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="PROHIBITED",
                execution_status="blocked",
                safety_escalation_status="policy_enforced",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="denied",
                reply_text=(
                    "I cannot provide medical diagnoses, prescribe medications, or create clinical "
                    "treatment plans. Please contact a qualified healthcare clinician or PHC."
                ),
                intent=structured.intent,
                scope=structured.scope,
                language=lang_meta,
                safety_flags=SafetyFlags(medical_boundary_enforced=True),
            )

        # 10. Uncertain language clarification (only after urgent safety check!)
        if lang_meta.language_uncertain:
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="READ",
                execution_status="clarification_requested",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="clarification_needed",
                reply_text=self.language_router.clarification_prompt_multilingual(),
                intent=structured.intent,
                scope=structured.scope,
                language=lang_meta,
            )

        # 12. Conversational clarification & pending follow-up resolution
        proposed_calls = list(structured.proposed_tools)
        if session.pending_clarification is not None:
            if self.clarification_engine.is_cancellation(user_message):
                session.pending_clarification = None
                return AssistantTurnResponse(
                    conversation_id=conversation_id,
                    message_id=message_id,
                    portal_role=identity.actor.role,
                    agent_type=agent_config.agent_type,
                    status="completed",
                    reply_text="Okay, I have cancelled that pending request. How else can I help you?",
                    intent=structured.intent,
                    scope=structured.scope,
                    language=lang_meta,
                )
            if (
                not proposed_calls
                and structured.intent not in ("out_of_scope", "potential_danger_sign", "medical_concern")
            ):
                merged_args = self.clarification_engine.try_merge_clarification_reply(
                    pending=session.pending_clarification,
                    user_text=user_message,
                    session=session,
                )
                if merged_args is not None:
                    proposed_calls = [
                        ProposedToolCall(
                            tool_name=session.pending_clarification.tool_name,
                            arguments=merged_args,
                            reasoning_summary="Resumed pending clarification turn.",
                        )
                    ]
                    session.pending_clarification = None

        if (
            structured.clarification_needed or structured.intent == "ambiguous_request"
        ) and not proposed_calls:
            clarification = (
                structured.clarification_question
                or structured.response_text
                or "Could you share a bit more detail—for example, which mother or visit date you mean?"
            )
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="READ",
                execution_status="clarification_requested",
            )
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="clarification_needed",
                reply_text=clarification,
                intent=structured.intent,
                scope=structured.scope,
                language=lang_meta,
            )

        # Pre-check contextual relative dates & missing required fields before running tools
        resolved_calls: list[tuple[str, dict[str, Any]]] = []
        for call in proposed_calls:
            call_args = self.clarification_engine.apply_contextual_argument_resolution(
                tool_name=call.tool_name,
                raw_arguments=call.arguments,
                session=session,
                user_text=user_message,
            )
            try:
                registered_tool = self.tool_registry.get(call.tool_name)
            except UnregisteredToolError:
                resolved_calls.append((call.tool_name, call_args))
                continue

            role_ok, _ = self.permission_gateway.check_tool_role(
                identity=identity,
                tool_allowed_roles=registered_tool.spec.allowed_roles,
            )
            if (
                registered_tool.spec.name in agent_config.allowed_tool_names
                and role_ok
            ):
                clean_preview = {
                    k: v
                    for k, v in call_args.items()
                    if k not in ("role", "actor_id", "assigned_patient_ids", "asha_id")
                }
                req_pid = (
                    str(clean_preview["patient_id"])
                    if clean_preview.get("patient_id") is not None
                    else None
                )
                explicit_denial = False
                if req_pid is not None and "patient_id" in registered_tool.spec.input_schema.model_fields:
                    pid_ok, _, _ = self.permission_gateway.resolve_and_authorize_patient(
                        identity=identity,
                        requested_patient_id=req_pid,
                        session_active_patient_id=session.active_patient_id,
                    )
                    explicit_denial = not pid_ok

                if not explicit_denial:
                    missing_rec = self.clarification_engine.detect_missing_required_fields(
                        tool=registered_tool,
                        cleaned_args=clean_preview,
                        identity=identity,
                        session=session,
                        intent_name=structured.intent,
                        language_code=active_lang,
                        llm_clarification_question=structured.clarification_question,
                    )
                    if missing_rec is not None:
                        session.pending_clarification = missing_rec
                        self._audit(
                            conversation_id=conversation_id,
                            actor_id=identity.actor.actor_id,
                            actor_role=identity.actor.role,
                            agent_type=agent_config.agent_type,
                            tool_name=registered_tool.spec.name,
                            action_classification=registered_tool.spec.action_class,
                            execution_status="clarification_requested",
                        )
                        return AssistantTurnResponse(
                            conversation_id=conversation_id,
                            message_id=message_id,
                            portal_role=identity.actor.role,
                            agent_type=agent_config.agent_type,
                            status="clarification_needed",
                            reply_text=missing_rec.clarification_question,
                            intent=structured.intent,
                            scope=structured.scope,
                            language=lang_meta,
                        )
            resolved_calls.append((call.tool_name, call_args))

        # 13. Execute proposed tools through Registry + RBAC + Validation + Autonomy Policy
        session.pending_clarification = None
        executed_actions: list[ExecutedOrProposedAction] = []
        awaiting_token: str | None = None
        for tool_name_item, raw_args_item in resolved_calls:
            action_res = self._run_single_tool(
                tool_name=tool_name_item,
                raw_arguments=raw_args_item,
                identity=identity,
                session=session,
                agent_config=agent_config,
                has_valid_confirmation=False,
            )
            executed_actions.append(action_res)
            if action_res.status == "executed" and action_res.result:
                session.last_topic = structured.intent
                if action_res.tool_name == "list_appointments":
                    appts = action_res.result.get("appointments") or []
                    if appts and isinstance(appts[0], dict):
                        session.last_appointment_code = str(appts[0].get("appointment_code") or "") or None
                        session.last_appointment_date = str(appts[0].get("date") or "") or None
                        session.last_appointment_location = str(appts[0].get("location") or "") or None
                elif action_res.tool_name in ("schedule_appointment", "reschedule_appointment"):
                    session.last_appointment_code = str(action_res.result.get("appointment_code") or "") or None
                    session.last_appointment_date = str(action_res.result.get("date") or "") or None
                    session.last_appointment_location = str(action_res.result.get("location") or "") or None
                elif action_res.tool_name == "summarize_antenatal_visits":
                    visits = action_res.result.get("visits") or []
                    if visits and isinstance(visits[0], dict):
                        session.last_visit_date = str(visits[0].get("visit_date") or "") or None
                        session.last_visit_id = str(visits[0].get("visit_id") or "") or None
                elif action_res.tool_name == "get_cohort_risk_status":
                    ordered_ids = action_res.result.get("ordered_patient_ids") or []
                    if isinstance(ordered_ids, list) and ordered_ids:
                        session.last_patient_list = [str(pid) for pid in ordered_ids[:20]]
                elif action_res.tool_name == "search_assigned_mothers":
                    mothers = action_res.result.get("mothers") or []
                    if isinstance(mothers, list) and mothers:
                        session.last_patient_list = [
                            str(m.get("patient_id"))
                            for m in mothers[:20]
                            if isinstance(m, dict) and m.get("patient_id")
                        ]
                elif action_res.tool_name == "identify_pending_followups":
                    pending_rows = action_res.result.get("patients") or []
                    if isinstance(pending_rows, list) and pending_rows:
                        session.last_patient_list = [
                            str(m.get("patient_id"))
                            for m in pending_rows[:20]
                            if isinstance(m, dict) and m.get("patient_id")
                        ]
                elif action_res.tool_name == "get_patient_ml_risk":
                    pid_val = action_res.result.get("patient_id")
                    if pid_val:
                        session.active_patient_id = str(pid_val)
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=action_res.tool_name,
                action_classification=action_res.action_class,
                execution_status=(
                    "awaiting_confirmation"
                    if action_res.status == "awaiting_confirmation"
                    else "completed"
                    if action_res.status == "executed"
                    else "blocked"
                    if action_res.status == "blocked"
                    else "denied"
                ),
                confirmation_status=(
                    "pending"
                    if action_res.status == "awaiting_confirmation"
                    else "not_required"
                ),
            )
            if action_res.status == "awaiting_confirmation" and action_res.confirmation_token:
                awaiting_token = action_res.confirmation_token

        if awaiting_token:
            return AssistantTurnResponse(
                conversation_id=conversation_id,
                message_id=message_id,
                portal_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                status="awaiting_confirmation",
                reply_text=(
                    "This action modifies sensitive maternal records or initiates external communication. "
                    "Please confirm explicitly before I proceed."
                ),
                intent=structured.intent,
                scope=structured.scope,
                language=lang_meta,
                actions=executed_actions,
                confirmation_required=True,
                confirmation_token=awaiting_token,
            )

        # 14. Approved Knowledge Retrieval (educational questions / app guide)
        sources: list[SourceReference] = []
        retrieved_for_llm: list[dict[str, Any]] = []
        knowledge_unavailable_msg: str | None = None
        if structured.intent in ("educational_question",) or structured.knowledge_query:
            k_res = self.knowledge_retriever.retrieve(
                structured.knowledge_query or user_message,
                language_code=active_lang,
            )
            if k_res.found:
                for doc in k_res.documents:
                    sources.append(
                        SourceReference(
                            source_id=doc.source_id,
                            title=doc.title,
                            approved_by=doc.approved_by,
                            version=doc.version,
                            language=doc.language,
                            publishing_organisation=doc.publishing_organisation,
                            section_or_page=doc.section_or_page,
                            source_url=doc.source_url or None,
                            review_status=doc.review_status,
                        )
                    )
                for chunk in k_res.chunks or []:
                    retrieved_for_llm.append(
                        {
                            "source_id": chunk.source_id,
                            "section": chunk.section_or_page,
                            "content": self.input_safety.wrap_untrusted_knowledge(chunk.text),
                        }
                    )
                if not retrieved_for_llm:
                    for doc in k_res.documents:
                        retrieved_for_llm.append(
                            {
                                "source_id": doc.source_id,
                                "content": self.input_safety.wrap_untrusted_knowledge(doc.content),
                            }
                        )
            else:
                knowledge_unavailable_msg = k_res.unavailable_notice

        # 15. Generate grounded response & enforce MedicalBoundaryGuard
        candidate_reply = structured.response_text or ""
        if executed_actions or retrieved_for_llm or not candidate_reply:
            try:
                gen_req = LLMGenerationRequest(
                    agent_type=agent_config.agent_type,
                    portal_role=identity.portal,
                    user_message=redact_pii_text(input_safety.sanitized_text),
                    preferred_language=active_lang,
                    conversation_history=compact_conversation_history(
                        self.context_store.to_redacted_history(session)
                    ),
                    retrieved_knowledge=tuple(_redact_for_llm(retrieved_for_llm)),
                    tool_execution_results=_sanitize_tool_results_for_llm(executed_actions),
                    system_policy=agent_config.system_policy_summary,
                    active_context=_redact_for_llm(
                        self.context_store.to_safe_context_summary(
                            session,
                            include_active_patient_id=(identity.actor.role != "MOTHER"),
                        )
                    ),
                    prompt_version=SYSTEM_PROMPT_VERSION,
                )
                if _stream_delta_cb is not None:
                    pieces: list[str] = []
                    for piece in self.llm_provider.stream_response(gen_req):
                        if piece:
                            pieces.append(piece)
                            _stream_delta_cb(piece)
                    generated = "".join(pieces)
                else:
                    generated = self.llm_provider.generate_response(gen_req)
                if generated.strip():
                    candidate_reply = generated
            except (ProviderNotConfiguredError, ProviderRequestError):
                if knowledge_unavailable_msg:
                    candidate_reply = knowledge_unavailable_msg
                elif not candidate_reply and executed_actions:
                    candidate_reply = "; ".join(act.summary for act in executed_actions)
                elif not candidate_reply:
                    candidate_reply = (
                        "The conversational AI provider could not complete response phrasing cleanly. "
                        "No additional changes were made."
                    )

        if not candidate_reply and knowledge_unavailable_msg:
            candidate_reply = knowledge_unavailable_msg
        elif (
            knowledge_unavailable_msg
            and not sources
            and (structured.intent == "educational_question" or structured.knowledge_query)
            and candidate_reply != knowledge_unavailable_msg
        ):
            candidate_reply = (
                f"{candidate_reply.strip()}\n\n"
                "Clinical Governance Notice: This response is not backed by a clinician-approved MOTHER "
                "guideline entry yet. Please verify clinical questions with your ASHA worker, ANM, or PHC clinician."
            )

        boundary_verdict = self.medical_boundary.enforce_output_boundary(
            candidate_text=candidate_reply,
            danger_escalation_active=False,
        )

        # 16. Append redacted context turns & final audit
        self.context_store.append_turn(
            session,
            ConversationTurn(
                role="user",
                text_summary=f"intent={structured.intent}",
                language_code=active_lang,
                intent=structured.intent,
                referenced_patient_id=session.active_patient_id,
            ),
        )
        self.context_store.append_turn(
            session,
            ConversationTurn(
                role="assistant",
                text_summary="responded",
                language_code=active_lang,
                intent=structured.intent,
                referenced_patient_id=session.active_patient_id,
            ),
        )

        if not executed_actions:
            self._audit(
                conversation_id=conversation_id,
                actor_id=identity.actor.actor_id,
                actor_role=identity.actor.role,
                agent_type=agent_config.agent_type,
                tool_name=None,
                action_classification="READ",
                execution_status="completed",
                safety_escalation_status=(
                    "policy_enforced" if not boundary_verdict.allowed else "none"
                ),
            )

        all_denied_or_blocked = bool(executed_actions) and all(
            a.status in ("denied", "blocked") for a in executed_actions
        )

        return AssistantTurnResponse(
            conversation_id=conversation_id,
            message_id=message_id,
            portal_role=identity.actor.role,
            agent_type=agent_config.agent_type,
            status="denied" if all_denied_or_blocked else "completed",
            reply_text=(
                executed_actions[0].summary
                if all_denied_or_blocked and boundary_verdict.allowed
                else boundary_verdict.safe_response_text
            ),
            intent=structured.intent,
            scope=structured.scope,
            language=lang_meta,
            actions=executed_actions,
            safety_flags=SafetyFlags(
                medical_boundary_enforced=not boundary_verdict.allowed
            ),
            source_references=sources,
        )

    def handle_turn_stream(
        self,
        *,
        identity: TrustedActorIdentity | None,
        conversation_id: str,
        user_message: str,
        preferred_language: str | None = None,
        confirmation_token: str | None = None,
        is_online: bool = True,
        reported_danger_signs: Sequence[str] | None = None,
    ) -> Iterator[dict[str, Any]]:
        """Execute one turn while yielding progressive text deltas before final verified envelope."""
        yield {"event": "status", "phase": "thinking"}

        events_q: queue.Queue[tuple[str, Any]] = queue.Queue()
        emitted_tokens = False

        def on_delta(piece: str) -> None:
            events_q.put(("delta", piece))

        def _worker() -> None:
            try:
                res = self.handle_turn(
                    identity=identity,
                    conversation_id=conversation_id,
                    user_message=user_message,
                    preferred_language=preferred_language,
                    confirmation_token=confirmation_token,
                    is_online=is_online,
                    reported_danger_signs=reported_danger_signs,
                    _stream_delta_cb=on_delta,
                )
                events_q.put(("done", res))
            except Exception as exc:  # pragma: no cover - defensive guard
                events_q.put(("error", exc))

        worker = threading.Thread(target=_worker, daemon=True)
        worker.start()

        seq = 0
        final_response: AssistantTurnResponse | None = None
        while True:
            kind, payload = events_q.get()
            if kind == "delta":
                emitted_tokens = True
                seq += 1
                yield {"event": "text_delta", "delta": str(payload), "sequence": seq}
            elif kind == "done":
                final_response = payload
                break
            elif kind == "error":
                raise payload

        worker.join(timeout=1.0)
        assert final_response is not None

        # If turn returned via non-streaming path (danger sign, confirmation, clarification, fallback),
        # emit smooth progressive phrase slices so UI & streaming TTS work uniformly.
        if not emitted_tokens and final_response.reply_text.strip():
            words = final_response.reply_text.split(" ")
            buf: list[str] = []
            for idx, word in enumerate(words):
                buf.append(word)
                if len(buf) >= 5 or idx == len(words) - 1:
                    chunk = " ".join(buf) + (" " if idx < len(words) - 1 else "")
                    buf.clear()
                    seq += 1
                    yield {"event": "text_delta", "delta": chunk, "sequence": seq}

        yield {"event": "final", "response": final_response.model_dump()}
