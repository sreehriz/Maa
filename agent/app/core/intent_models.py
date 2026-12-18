"""Strict Pydantic v2 schemas for natural-language intent, tool calls, and API I/O."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

IntentCategory = Literal[
    "educational_question",
    "patient_record_enquiry",
    "appointment_enquiry",
    "appointment_scheduling",
    "reminder_creation",
    "antenatal_visit_operation",
    "asha_connection_request",
    "general_conversation",
    "out_of_scope",
    "medical_concern",
    "potential_danger_sign",
    "ambiguous_request",
]

ScopeClassification = Literal[
    "in_scope",
    "out_of_scope",
    "urgent_medical_concern",
]

ActionClass = Literal[
    "READ",
    "LOW_RISK_WRITE",
    "SENSITIVE_WRITE",
    "EXTERNAL_ACTION",
    "PROHIBITED",
]

SupportedLanguageCode = Literal["en", "kn", "ml", "hi", "tcy"]


class ProposedToolCall(BaseModel):
    """Structured tool invocation proposed by an LLM (validated strictly before execution)."""

    model_config = ConfigDict(extra="forbid")

    tool_name: str = Field(..., min_length=1, max_length=80)
    arguments: dict[str, Any] = Field(default_factory=dict)
    reasoning_summary: str = Field(default="", max_length=300)


class StructuredIntent(BaseModel):
    """Validated schema required from LLMProvider.interpret_intent."""

    model_config = ConfigDict(extra="forbid")

    intent: IntentCategory
    scope: ScopeClassification = "in_scope"
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)
    detected_language: str = Field(default="en", min_length=2, max_length=16)
    language_uncertain: bool = False
    mixed_language_codes: list[str] = Field(default_factory=list)
    clarification_needed: bool = False
    clarification_question: str | None = None
    proposed_tools: list[ProposedToolCall] = Field(default_factory=list)
    response_text: str | None = None
    referenced_patient_hint: str | None = None
    potential_danger_signs: list[str] = Field(default_factory=list)
    requested_action_class: ActionClass | None = None
    knowledge_query: str | None = None


class ExecutedOrProposedAction(BaseModel):
    """Action metadata returned to callers in AssistantTurnResponse."""

    model_config = ConfigDict(extra="forbid")

    tool_name: str
    action_class: ActionClass
    status: Literal[
        "executed",
        "awaiting_confirmation",
        "blocked",
        "denied",
        "validation_failed",
    ]
    confirmation_token: str | None = None
    lifecycle_state: Literal[
        "planned",
        "awaiting_confirmation",
        "executing",
        "completed",
        "failed",
        "pending_external_delivery",
    ] = "completed"
    summary: str
    result: dict[str, Any] | None = None


class SourceReference(BaseModel):
    """Provenance record for approved retrieved maternal health knowledge."""

    model_config = ConfigDict(extra="forbid")

    source_id: str
    title: str
    approved_by: str
    version: str
    language: str
    publishing_organisation: str | None = None
    section_or_page: str | None = None
    source_url: str | None = None
    review_status: str | None = None


class LanguageMetadata(BaseModel):
    """Explicit language metadata returned with every assistant response."""

    model_config = ConfigDict(extra="forbid")

    active_language: str
    language_name: str
    detected_input_language: str
    is_mixed_language: bool = False
    mixed_languages: list[str] = Field(default_factory=list)
    language_uncertain: bool = False
    text_supported: bool = True
    stt_supported: bool = False
    tts_supported: bool = False


class SafetyFlags(BaseModel):
    """Safety, escalation, and medical-boundary state surfaced cleanly."""

    model_config = ConfigDict(extra="forbid")

    danger_sign_escalated: bool = False
    triggered_danger_signs: list[str] = Field(default_factory=list)
    medical_boundary_enforced: bool = False
    input_safety_flagged: bool = False
    declares_patient_safe: Literal[False] = False
    human_escalation_status: str | None = None
    notification_delivery_confirmed: bool = False


class AssistantTurnResponse(BaseModel):
    """Canonical structured output returned by AgentOrchestrator and /api/assistant/message."""

    model_config = ConfigDict(extra="forbid")

    conversation_id: str
    message_id: str
    portal_role: str
    agent_type: str
    status: Literal[
        "completed",
        "awaiting_confirmation",
        "clarification_needed",
        "escalated",
        "out_of_scope",
        "denied",
        "offline_unavailable",
        "provider_unavailable",
        "error",
    ]
    reply_text: str
    speech_text: str | None = None
    intent: IntentCategory | None = None
    scope: ScopeClassification | None = None
    language: LanguageMetadata
    actions: list[ExecutedOrProposedAction] = Field(default_factory=list)
    confirmation_required: bool = False
    confirmation_token: str | None = None
    safety_flags: SafetyFlags = Field(default_factory=SafetyFlags)
    source_references: list[SourceReference] = Field(default_factory=list)
    error_detail: str | None = None

    @model_validator(mode="after")
    def _populate_speech_text_if_missing(self) -> "AssistantTurnResponse":
        if self.speech_text is None:
            from agent.app.voice.speech_normalizer import normalize_for_speech

            self.speech_text = normalize_for_speech(
                self.reply_text,
                language_code=self.language.active_language,
            )
        return self
