"""Approved appointment enquiry tool."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from agent.app.tools.base_tool import BaseTool, ToolExecutionContext, ToolSpecification


class ListAppointmentsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    status_filter: str | None = Field(default=None, max_length=24)


class ListAppointmentsOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = None
    count: int
    appointments: list[dict[str, Any]]


class ListAppointmentsTool(BaseTool):
    spec = ToolSpecification(
        name="list_appointments",
        description="List scheduled or past antenatal appointments for an authorized mother.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=ListAppointmentsInput,
        output_schema=ListAppointmentsOutput,
        action_class="READ",
        permission_requirements="Mother: own appointments only; ASHA: assigned patients only.",
        confirmation_required=False,
        validation_rules=("patient_id enforced via PermissionGateway",),
        audit_requirements="Record actor, role, tool_name, execution status.",
    )

    def run(
        self,
        validated_input: ListAppointmentsInput,
        context: ToolExecutionContext,
    ) -> ListAppointmentsOutput:
        pid = context.resolved_patient_id or validated_input.patient_id
        if not pid:
            return ListAppointmentsOutput(patient_id=None, count=0, appointments=[])
        adapter = context.resolve_adapter()
        matches = adapter.list_appointments(
            actor=context.identity.actor,
            patient_id=pid,
            status_filter=validated_input.status_filter,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return ListAppointmentsOutput(
            patient_id=pid.strip().upper(),
            count=len(matches),
            appointments=[apt.model_dump() for apt in matches],
        )
