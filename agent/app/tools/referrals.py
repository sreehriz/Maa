"""Approved ASHA referral preparation and non-PII community outreach tools (Stage 3.2)."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from agent.app.tools.base_tool import BaseTool, ToolExecutionContext, ToolSpecification


class PrepareReferralDraftInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str = Field(..., min_length=2, max_length=32)
    protocol_trigger: str = Field(..., min_length=3, max_length=160)
    urgency: str = Field(default="priority", pattern=r"^(routine|priority|emergency)$")
    summary_notes: str = Field(default="", max_length=400)
    destination_facility: str = Field(
        default="Nearest Primary Health Centre (PHC)", max_length=120
    )
    idempotency_key: str | None = Field(default=None, max_length=80)


class PrepareReferralDraftOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    referral_id: str
    patient_id: str
    protocol_trigger: str
    urgency: str
    destination_facility: str
    status: str
    clinician_disclaimer: str


class PrepareReferralDraftTool(BaseTool):
    spec = ToolSpecification(
        name="prepare_referral_draft",
        description=(
            "Prepare a protocol-grounded facility referral draft with explicit reason and "
            "clinician-review disclaimer (SENSITIVE_WRITE requiring confirmation)."
        ),
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=PrepareReferralDraftInput,
        output_schema=PrepareReferralDraftOutput,
        action_class="SENSITIVE_WRITE",
        permission_requirements="ASHA assigned patients or explicitly authorized supervisor only.",
        confirmation_required=True,
        validation_rules=("patient_id required", "protocol_trigger required", "confirmation mandatory"),
        audit_requirements="Audit referral_id and protocol_trigger without raw notes.",
    )

    def run(
        self,
        validated_input: PrepareReferralDraftInput,
        context: ToolExecutionContext,
    ) -> PrepareReferralDraftOutput:
        pid = context.resolved_patient_id or validated_input.patient_id
        adapter = context.resolve_adapter()
        saved = adapter.create_referral_draft(
            actor=context.identity.actor,
            patient_id=pid,
            protocol_trigger=validated_input.protocol_trigger,
            urgency=validated_input.urgency,
            summary_notes=validated_input.summary_notes,
            destination_facility=validated_input.destination_facility,
            idempotency_key=validated_input.idempotency_key,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return PrepareReferralDraftOutput(
            referral_id=saved.referral_id,
            patient_id=saved.patient_id,
            protocol_trigger=saved.protocol_trigger,
            urgency=saved.urgency,
            destination_facility=saved.destination_facility,
            status=saved.status,
            clinician_disclaimer="Non-diagnostic referral preparation; physician/ANM clinical evaluation governs care.",
        )


class PrepareCommunityOutreachInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: str = Field(..., min_length=3, max_length=120)
    target_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class PrepareCommunityOutreachOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: str
    target_date: str
    assigned_cohort_count: int
    priority_followup_count: int
    non_pii_announcement_draft: str


class PrepareCommunityOutreachTool(BaseTool):
    spec = ToolSpecification(
        name="prepare_community_outreach",
        description=(
            "Create anonymized ASHA cohort follow-up counts and educational outreach announcements "
            "without disclosing individual patient identities."
        ),
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=PrepareCommunityOutreachInput,
        output_schema=PrepareCommunityOutreachOutput,
        action_class="READ",
        permission_requirements="ASHA or explicitly authorized supervisor only; zero individual PII in output.",
        confirmation_required=False,
        validation_rules=("non-empty topic",),
        audit_requirements="Audit outreach preparation without PII.",
    )

    def run(
        self,
        validated_input: PrepareCommunityOutreachInput,
        context: ToolExecutionContext,
    ) -> PrepareCommunityOutreachOutput:
        adapter = context.resolve_adapter()
        summary = adapter.build_community_outreach_summary(
            actor=context.identity.actor,
            topic=validated_input.topic,
            target_date=validated_input.target_date,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return PrepareCommunityOutreachOutput(**summary)
