"""Approved antenatal visit summary, overdue follow-up, and sensitive recording tools."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from agent.app.tools.base_tool import BaseTool, ToolExecutionContext, ToolSpecification


class SummarizeAntenatalVisitsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    limit: int = Field(default=5, ge=1, le=20)


class SummarizeAntenatalVisitsOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = None
    total_visits: int
    visits: list[dict[str, Any]]


class SummarizeAntenatalVisitsTool(BaseTool):
    spec = ToolSpecification(
        name="summarize_antenatal_visits",
        description="Summarize recorded antenatal visit history for an authorized mother.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=SummarizeAntenatalVisitsInput,
        output_schema=SummarizeAntenatalVisitsOutput,
        action_class="READ",
        permission_requirements="Mother: own visits only; ASHA: assigned mothers only.",
        confirmation_required=False,
        validation_rules=("limit between 1 and 20",),
        audit_requirements="Log visit count summary without exposing vitals in logs.",
    )

    def run(
        self,
        validated_input: SummarizeAntenatalVisitsInput,
        context: ToolExecutionContext,
    ) -> SummarizeAntenatalVisitsOutput:
        pid = context.resolved_patient_id or validated_input.patient_id
        if not pid:
            return SummarizeAntenatalVisitsOutput(patient_id=None, total_visits=0, visits=[])
        adapter = context.resolve_adapter()
        total, visits = adapter.list_antenatal_visits(
            actor=context.identity.actor,
            patient_id=pid,
            limit=validated_input.limit,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return SummarizeAntenatalVisitsOutput(
            patient_id=pid.strip().upper(),
            total_visits=total,
            visits=[v.model_dump() for v in visits],
        )


class IdentifyPendingFollowupsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    include_routine: bool = False


class IdentifyPendingFollowupsOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pending_count: int
    patients: list[dict[str, Any]]


class IdentifyPendingFollowupsTool(BaseTool):
    spec = ToolSpecification(
        name="identify_pending_followups",
        description="Identify assigned patients with overdue or pending antenatal follow-ups.",
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=IdentifyPendingFollowupsInput,
        output_schema=IdentifyPendingFollowupsOutput,
        action_class="READ",
        permission_requirements="ASHA worker assigned cohort or explicitly authorized supervisor.",
        confirmation_required=False,
        validation_rules=("boolean include_routine only",),
        audit_requirements="Log pending follow-up count without leaking personal phones.",
    )

    def run(
        self,
        validated_input: IdentifyPendingFollowupsInput,
        context: ToolExecutionContext,
    ) -> IdentifyPendingFollowupsOutput:
        adapter = context.resolve_adapter()
        due_models = adapter.identify_pending_followups(
            actor=context.identity.actor,
            include_routine=validated_input.include_routine,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        due_list = [
            {
                "patient_id": p.patient_id,
                "full_name": p.full_name,
                "village": p.village,
                "gestational_week": p.gestational_week,
                "care_status": p.care_status,
                "next_visit": p.next_visit,
            }
            for p in due_models
        ]
        return IdentifyPendingFollowupsOutput(
            pending_count=len(due_list),
            patients=due_list[:25],
        )


class RecordAntenatalVisitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str = Field(..., min_length=2, max_length=32)
    visit_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    visit_type: str = Field(
        ...,
        pattern=r"^(home-visit|health-centre-visit|hospital-visit|other)$",
    )
    systolic_bp: int | None = Field(default=None, ge=50, le=260)
    diastolic_bp: int | None = Field(default=None, ge=30, le=160)
    weight_kg: float | None = Field(default=None, ge=25.0, le=200.0)
    observations: str = Field(default="", max_length=500)
    idempotency_key: str | None = Field(default=None, max_length=80)


class RecordAntenatalVisitOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    visit_id: str
    patient_id: str
    visit_date: str
    recorded_by: str


class RecordAntenatalVisitTool(BaseTool):
    spec = ToolSpecification(
        name="record_antenatal_visit",
        description="Record a validated antenatal visit entry for an assigned patient (SENSITIVE_WRITE requiring confirmation).",
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=RecordAntenatalVisitInput,
        output_schema=RecordAntenatalVisitOutput,
        action_class="SENSITIVE_WRITE",
        permission_requirements="ASHA worker assigned patient only (or explicitly authorized supervisor); explicit user confirmation required.",
        confirmation_required=True,
        validation_rules=(
            "YYYY-MM-DD visit_date required",
            "validated systolic_bp > diastolic_bp when both supplied",
        ),
        audit_requirements="Audit visit_id and actor without logging clinical measurement values.",
    )

    def run(
        self,
        validated_input: RecordAntenatalVisitInput,
        context: ToolExecutionContext,
    ) -> RecordAntenatalVisitOutput:
        pid = context.resolved_patient_id or validated_input.patient_id.upper()
        adapter = context.resolve_adapter()
        saved = adapter.record_antenatal_visit(
            actor=context.identity.actor,
            patient_id=pid,
            visit_date=validated_input.visit_date,
            visit_type=validated_input.visit_type,
            systolic_bp=validated_input.systolic_bp,
            diastolic_bp=validated_input.diastolic_bp,
            weight_kg=validated_input.weight_kg,
            observations=validated_input.observations,
            idempotency_key=validated_input.idempotency_key,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return RecordAntenatalVisitOutput(
            visit_id=saved.visit_id,
            patient_id=saved.patient_id,
            visit_date=saved.visit_date,
            recorded_by=saved.recorded_by,
        )
