"""Approved ASHA connection and emergency communication tools (EXTERNAL_ACTION)."""

from __future__ import annotations

from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, Field

from agent.app.tools.base_tool import BaseTool, ToolExecutionContext, ToolSpecification


class RequestAshaConnectionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    topic: str = Field(..., min_length=3, max_length=200)
    urgency: str = Field(default="routine", pattern=r"^(routine|priority)$")


class RequestAshaConnectionOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: str
    patient_id: str
    target_asha_id: str
    status: str


class RequestAshaConnectionTool(BaseTool):
    spec = ToolSpecification(
        name="request_asha_connection",
        description="Send a follow-up request connecting the mother with her assigned ASHA worker (EXTERNAL_ACTION requiring confirmation).",
        allowed_roles=("MOTHER", "ASHA_WORKER"),
        input_schema=RequestAshaConnectionInput,
        output_schema=RequestAshaConnectionOutput,
        action_class="EXTERNAL_ACTION",
        permission_requirements="Mother: own ASHA worker only; ASHA: assigned cohort only. Requires explicit user confirmation.",
        confirmation_required=True,
        validation_rules=("topic required", "external action confirmation mandatory"),
        audit_requirements="Record request_id and target_asha_id without raw message text.",
    )

    def run(
        self,
        validated_input: RequestAshaConnectionInput,
        context: ToolExecutionContext,
    ) -> RequestAshaConnectionOutput:
        pid = context.resolved_patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        queued = adapter.queue_asha_connection(
            actor=context.identity.actor,
            patient_id=pid,
            topic=validated_input.topic,
            urgency=validated_input.urgency,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return RequestAshaConnectionOutput(
            request_id=queued["request_id"],
            patient_id=queued["patient_id"],
            target_asha_id=queued["target_asha_id"],
            status=queued["status"],
        )
