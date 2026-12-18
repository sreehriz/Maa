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


class CheckAppointmentAvailabilityInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    preferred_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    days_ahead: int = Field(default=7, ge=1, le=14)


class CheckAppointmentAvailabilityOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str
    slot_count: int
    available_slots: list[dict[str, Any]]


class CheckAppointmentAvailabilityTool(BaseTool):
    spec = ToolSpecification(
        name="check_appointment_availability",
        description="Check verified available antenatal clinic appointment slots before scheduling or rescheduling.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=CheckAppointmentAvailabilityInput,
        output_schema=CheckAppointmentAvailabilityOutput,
        action_class="READ",
        permission_requirements="Mother: own schedule only; ASHA: assigned cohort only.",
        confirmation_required=False,
        validation_rules=("verified schedule lookup only; never fabricate availability",),
        audit_requirements="Log availability check without PII.",
    )

    def run(
        self,
        validated_input: CheckAppointmentAvailabilityInput,
        context: ToolExecutionContext,
    ) -> CheckAppointmentAvailabilityOutput:
        pid = context.resolved_patient_id or validated_input.patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        slots = adapter.check_appointment_availability(
            actor=context.identity.actor,
            patient_id=pid,
            preferred_date=validated_input.preferred_date,
            days_ahead=validated_input.days_ahead,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return CheckAppointmentAvailabilityOutput(
            patient_id=pid.strip().upper(),
            slot_count=len(slots),
            available_slots=[s.model_dump() for s in slots],
        )


class ScheduleAppointmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    appointment_time: str = Field(default="10:00 AM", min_length=3, max_length=24)
    appointment_type: str = Field(
        default="antenatal-checkup",
        pattern=r"^(antenatal-checkup|home-visit|lab-followup|other)$",
    )
    location: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=250)
    idempotency_key: str | None = Field(default=None, max_length=80)


class ScheduleAppointmentOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    appointment_code: str
    patient_id: str
    date: str
    appointment_time: str | None = None
    location: str
    status: str


class ScheduleAppointmentTool(BaseTool):
    spec = ToolSpecification(
        name="schedule_appointment",
        description="Book a verified antenatal appointment slot into the schedule after explicit confirmation.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=ScheduleAppointmentInput,
        output_schema=ScheduleAppointmentOutput,
        action_class="SENSITIVE_WRITE",
        permission_requirements="Mother: self only; ASHA: assigned patients only; explicit confirmation mandatory.",
        confirmation_required=True,
        validation_rules=("YYYY-MM-DD date", "duplicate slot prevention"),
        audit_requirements="Audit appointment_code creation.",
    )

    def run(
        self,
        validated_input: ScheduleAppointmentInput,
        context: ToolExecutionContext,
    ) -> ScheduleAppointmentOutput:
        pid = context.resolved_patient_id or validated_input.patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        saved = adapter.schedule_appointment(
            actor=context.identity.actor,
            patient_id=pid,
            date=validated_input.date,
            appointment_time=validated_input.appointment_time,
            appointment_type=validated_input.appointment_type,
            location=validated_input.location,
            notes=validated_input.notes,
            idempotency_key=validated_input.idempotency_key,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return ScheduleAppointmentOutput(
            appointment_code=saved.appointment_code,
            patient_id=saved.patient_id,
            date=saved.date,
            appointment_time=saved.appointment_time,
            location=saved.location,
            status=saved.status,
        )


class RescheduleAppointmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    appointment_code: str = Field(..., min_length=3, max_length=40)
    new_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    new_time: str | None = Field(default=None, max_length=24)
    location: str | None = Field(default=None, max_length=120)
    reason: str = Field(default="", max_length=200)


class RescheduleAppointmentOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    appointment_code: str
    patient_id: str
    date: str
    appointment_time: str | None = None
    location: str
    status: str


class RescheduleAppointmentTool(BaseTool):
    spec = ToolSpecification(
        name="reschedule_appointment",
        description="Reschedule an existing appointment for an authorized mother after explicit confirmation.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=RescheduleAppointmentInput,
        output_schema=RescheduleAppointmentOutput,
        action_class="SENSITIVE_WRITE",
        permission_requirements="Mother: own appointment only; ASHA: assigned patients only; confirmation required.",
        confirmation_required=True,
        validation_rules=("existing appointment_code owned by patient", "YYYY-MM-DD new_date"),
        audit_requirements="Audit appointment_code reschedule.",
    )

    def run(
        self,
        validated_input: RescheduleAppointmentInput,
        context: ToolExecutionContext,
    ) -> RescheduleAppointmentOutput:
        pid = context.resolved_patient_id or validated_input.patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        updated = adapter.reschedule_appointment(
            actor=context.identity.actor,
            patient_id=pid,
            appointment_code=validated_input.appointment_code,
            new_date=validated_input.new_date,
            new_time=validated_input.new_time,
            location=validated_input.location,
            reason=validated_input.reason,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return RescheduleAppointmentOutput(
            appointment_code=updated.appointment_code,
            patient_id=updated.patient_id,
            date=updated.date,
            appointment_time=updated.appointment_time,
            location=updated.location,
            status=updated.status,
        )


class CancelAppointmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    appointment_code: str = Field(..., min_length=3, max_length=40)
    reason: str = Field(default="", max_length=200)


class CancelAppointmentOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    appointment_code: str
    patient_id: str
    date: str
    status: str


class CancelAppointmentTool(BaseTool):
    spec = ToolSpecification(
        name="cancel_appointment",
        description="Cancel a scheduled appointment cleanly after explicit user confirmation.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=CancelAppointmentInput,
        output_schema=CancelAppointmentOutput,
        action_class="SENSITIVE_WRITE",
        permission_requirements="Mother: own appointment only; ASHA: assigned patients only; confirmation mandatory.",
        confirmation_required=True,
        validation_rules=("existing appointment_code owned by patient", "confirmation token mandatory"),
        audit_requirements="Audit appointment_code cancellation.",
    )

    def run(
        self,
        validated_input: CancelAppointmentInput,
        context: ToolExecutionContext,
    ) -> CancelAppointmentOutput:
        pid = context.resolved_patient_id or validated_input.patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        cancelled = adapter.cancel_appointment(
            actor=context.identity.actor,
            patient_id=pid,
            appointment_code=validated_input.appointment_code,
            reason=validated_input.reason,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return CancelAppointmentOutput(
            appointment_code=cancelled.appointment_code,
            patient_id=cancelled.patient_id,
            date=cancelled.date,
            status=cancelled.status,
        )
