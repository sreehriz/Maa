"""Approved low-risk reminder creation tool."""

from __future__ import annotations

from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, Field

from agent.app.tools.base_tool import BaseTool, ToolExecutionContext, ToolSpecification


class CreateReminderInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    title: str = Field(..., min_length=2, max_length=120)
    due_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    notes: str = Field(default="", max_length=250)
    idempotency_key: str | None = Field(default=None, max_length=80)


class CreateReminderOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reminder_id: str
    patient_id: str
    title: str
    due_date: str
    status: str


class CreateReminderTool(BaseTool):
    spec = ToolSpecification(
        name="create_reminder",
        description="Create a reversible reminder (e.g., check-up or hydration reminder) when unambiguous.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=CreateReminderInput,
        output_schema=CreateReminderOutput,
        action_class="LOW_RISK_WRITE",
        permission_requirements="Mother: self only; ASHA: assigned patients only.",
        confirmation_required=False,
        validation_rules=("non-empty title", "YYYY-MM-DD due_date"),
        audit_requirements="Audit reminder_id creation without sensitive health notes.",
    )

    def run(
        self,
        validated_input: CreateReminderInput,
        context: ToolExecutionContext,
    ) -> CreateReminderOutput:
        pid = context.resolved_patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        saved = adapter.create_reminder(
            actor=context.identity.actor,
            patient_id=pid,
            title=validated_input.title,
            due_date=validated_input.due_date,
            notes=validated_input.notes,
            idempotency_key=validated_input.idempotency_key,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return CreateReminderOutput(
            reminder_id=saved.reminder_id,
            patient_id=saved.patient_id,
            title=saved.title,
            due_date=saved.due_date,
            status=saved.status,
        )


class ListRemindersInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    status_filter: str | None = Field(
        default=None, pattern=r"^(scheduled|completed|cancelled|pending)$"
    )


class ListRemindersOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str
    count: int
    reminders: list[dict[str, str]]


class ListRemindersTool(BaseTool):
    spec = ToolSpecification(
        name="list_reminders",
        description="List scheduled, completed, or cancelled reminders within authorized patient scope.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=ListRemindersInput,
        output_schema=ListRemindersOutput,
        action_class="READ",
        permission_requirements="Mother: self only; ASHA: assigned patients only.",
        confirmation_required=False,
        validation_rules=("valid optional status_filter",),
        audit_requirements="Log reminder list count without sensitive health notes.",
    )

    def run(
        self,
        validated_input: ListRemindersInput,
        context: ToolExecutionContext,
    ) -> ListRemindersOutput:
        pid = context.resolved_patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        items = adapter.list_reminders(
            actor=context.identity.actor,
            patient_id=pid,
            status_filter=validated_input.status_filter,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return ListRemindersOutput(
            patient_id=pid,
            count=len(items),
            reminders=[
                {
                    "reminder_id": item.reminder_id,
                    "title": item.title,
                    "due_date": item.due_date,
                    "status": item.status,
                    "sync_status": item.sync_status,
                }
                for item in items
            ],
        )


class UpdateReminderInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)
    reminder_id: str = Field(..., min_length=3, max_length=40)
    status: str | None = Field(default=None, pattern=r"^(scheduled|completed|cancelled|pending)$")
    due_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    title: str | None = Field(default=None, min_length=2, max_length=120)


class UpdateReminderOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reminder_id: str
    patient_id: str
    title: str
    due_date: str
    status: str


class UpdateReminderTool(BaseTool):
    spec = ToolSpecification(
        name="update_reminder",
        description="Complete, cancel, or reschedule a permitted reminder when unambiguous.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=UpdateReminderInput,
        output_schema=UpdateReminderOutput,
        action_class="LOW_RISK_WRITE",
        permission_requirements="Mother: own reminders only; ASHA: assigned cohort only.",
        confirmation_required=False,
        validation_rules=("reminder_id required", "status in scheduled|completed|cancelled|pending"),
        audit_requirements="Audit reminder_id status change.",
    )

    def run(
        self,
        validated_input: UpdateReminderInput,
        context: ToolExecutionContext,
    ) -> UpdateReminderOutput:
        pid = context.resolved_patient_id or context.identity.actor.actor_id
        adapter = context.resolve_adapter()
        updated = adapter.update_reminder(
            actor=context.identity.actor,
            patient_id=pid,
            reminder_id=validated_input.reminder_id,
            status=validated_input.status,
            due_date=validated_input.due_date,
            title=validated_input.title,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return UpdateReminderOutput(
            reminder_id=updated.reminder_id,
            patient_id=updated.patient_id,
            title=updated.title,
            due_date=updated.due_date,
            status=updated.status,
        )
