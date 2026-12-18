"""Approved patient-record read and follow-up planning tools."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from agent.app.tools.base_tool import BaseTool, ToolExecutionContext, ToolSpecification


class SearchAssignedMothersInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(default="", max_length=100)
    status_filter: str | None = Field(default=None, max_length=32)


class SearchAssignedMothersOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    count: int
    patients: list[dict[str, Any]]


class SearchAssignedMothersTool(BaseTool):
    spec = ToolSpecification(
        name="search_assigned_mothers",
        description="Search mothers strictly assigned to the authenticated ASHA worker (or authorized supervisor).",
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=SearchAssignedMothersInput,
        output_schema=SearchAssignedMothersOutput,
        action_class="READ",
        permission_requirements="Restricted to patients assigned to authenticated ASHA worker unless explicitly authorized supervisor.",
        confirmation_required=False,
        validation_rules=("query max 100 chars", "no arbitrary field filters"),
        audit_requirements="Log search execution count without returning PII to logs.",
    )

    def run(
        self,
        validated_input: SearchAssignedMothersInput,
        context: ToolExecutionContext,
    ) -> SearchAssignedMothersOutput:
        adapter = context.resolve_adapter()
        cohort = adapter.search_assigned_mothers(
            actor=context.identity.actor,
            query=validated_input.query,
            status_filter=validated_input.status_filter,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        results = [
            {
                "patient_id": rec.patient_id,
                "full_name": rec.full_name,
                "village": rec.village,
                "gestational_week": rec.gestational_week,
                "trimester": rec.trimester,
                "care_status": rec.care_status,
                "next_visit": rec.next_visit,
            }
            for rec in cohort
        ]
        return SearchAssignedMothersOutput(count=len(results), patients=results[:20])


class GetPatientProfileInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str | None = Field(default=None, max_length=32)


class GetPatientProfileOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    found: bool
    patient_id: str | None = None
    profile: dict[str, Any] = Field(default_factory=dict)
    missing_fields: list[str] = Field(default_factory=list)


class GetPatientProfileTool(BaseTool):
    spec = ToolSpecification(
        name="get_patient_profile",
        description="Read permitted pregnancy overview and non-sensitive profile summary for a single authorized patient.",
        allowed_roles=("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=GetPatientProfileInput,
        output_schema=GetPatientProfileOutput,
        action_class="READ",
        permission_requirements="Mother: self only; ASHA: assigned patients only.",
        confirmation_required=False,
        validation_rules=("target patient_id enforced via PermissionGateway",),
        audit_requirements="Record actor, role, tool_name, and patient reference only.",
    )

    def run(
        self,
        validated_input: GetPatientProfileInput,
        context: ToolExecutionContext,
    ) -> GetPatientProfileOutput:
        pid = context.resolved_patient_id or validated_input.patient_id
        if not pid:
            return GetPatientProfileOutput(found=False)
        adapter = context.resolve_adapter()
        patient, missing = adapter.get_patient_profile(
            actor=context.identity.actor,
            patient_id=pid,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        if patient is None:
            return GetPatientProfileOutput(found=False, patient_id=pid.strip().upper())

        return GetPatientProfileOutput(
            found=True,
            patient_id=patient.patient_id,
            profile={
                "patient_id": patient.patient_id,
                "full_name": patient.full_name,
                "village": patient.village,
                "gestational_week": patient.gestational_week,
                "trimester": patient.trimester,
                "edd": patient.edd,
                "assigned_asha_id": patient.assigned_asha_id,
                "care_status": patient.care_status,
                "sync_status": patient.sync_status,
            },
            missing_fields=missing,
        )


class PrepareFollowupPlanInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str = Field(..., min_length=2, max_length=32)
    focus_notes: str = Field(default="", max_length=250)


class PrepareFollowupPlanOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str
    checklist: list[str]
    disclaimer: str


class PrepareFollowupPlanTool(BaseTool):
    spec = ToolSpecification(
        name="prepare_followup_plan",
        description="Prepare a non-diagnostic ASHA follow-up coordination checklist for an assigned patient.",
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=PrepareFollowupPlanInput,
        output_schema=PrepareFollowupPlanOutput,
        action_class="READ",
        permission_requirements="ASHA: assigned patients only; does not prescribe medications or clinical treatments.",
        confirmation_required=False,
        validation_rules=("valid assigned patient_id required",),
        audit_requirements="Log checklist generation without clinical vitals.",
    )

    def run(
        self,
        validated_input: PrepareFollowupPlanInput,
        context: ToolExecutionContext,
    ) -> PrepareFollowupPlanOutput:
        pid = context.resolved_patient_id or validated_input.patient_id.upper()
        adapter = context.resolve_adapter()
        patient, missing = adapter.get_patient_profile(
            actor=context.identity.actor,
            patient_id=pid,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        checklist = [
            f"Confirm next scheduled antenatal visit date for patient {pid} (current: {patient.next_visit if patient else 'Pending'}).",
            "Review approved maternal danger-sign checklist with the mother.",
            "Record actual blood pressure, weight, and symptoms during home/PHC visit.",
        ]
        if missing:
            checklist.append(f"Update unrecorded profile/visit items: {', '.join(missing)}.")
        if validated_input.focus_notes.strip():
            checklist.append(f"ASHA coordination focus: {validated_input.focus_notes.strip()}")
        return PrepareFollowupPlanOutput(
            patient_id=pid,
            checklist=checklist,
            disclaimer="Coordination checklist only — not a medical diagnosis or clinical treatment plan.",
        )


class GenerateDailyTaskSummaryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    include_routine: bool = False


class GenerateDailyTaskSummaryOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    summary_date: str
    assigned_cohort_count: int
    overdue_count: int
    upcoming_week_count: int
    priority_followup_count: int
    pending_reminder_count: int
    overdue_appointments: list[dict[str, Any]]
    upcoming_appointments: list[dict[str, Any]]
    priority_followups: list[dict[str, Any]]
    pending_reminders: list[dict[str, Any]]


class GenerateDailyTaskSummaryTool(BaseTool):
    spec = ToolSpecification(
        name="generate_daily_task_summary",
        description="Generate prioritized ASHA daily/weekly workflow tasks (overdue visits, flagged follow-ups, and reminders).",
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=GenerateDailyTaskSummaryInput,
        output_schema=GenerateDailyTaskSummaryOutput,
        action_class="READ",
        permission_requirements="Restricted strictly to assigned ASHA cohort or authorized supervisor.",
        confirmation_required=False,
        validation_rules=("read-only summary over verified records",),
        audit_requirements="Log daily task summary counts without PII.",
    )

    def run(
        self,
        validated_input: GenerateDailyTaskSummaryInput,
        context: ToolExecutionContext,
    ) -> GenerateDailyTaskSummaryOutput:
        adapter = context.resolve_adapter()
        summary = adapter.generate_daily_task_summary(
            actor=context.identity.actor,
            include_routine=validated_input.include_routine,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return GenerateDailyTaskSummaryOutput(**summary)


class UpdatePatientRecordNotesInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str = Field(..., min_length=2, max_length=32)
    next_visit: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    care_status: str | None = Field(
        default=None, pattern=r"^(routine|follow-up|flagged)$"
    )
    coordination_note: str = Field(default="", max_length=300)
    expected_version: int | None = Field(default=None, ge=1)


class UpdatePatientRecordNotesOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str
    next_visit: str
    care_status: str
    version: int
    sync_status: str


class UpdatePatientRecordNotesTool(BaseTool):
    spec = ToolSpecification(
        name="update_patient_record_notes",
        description="Update permitted ASHA follow-up coordination fields (next_visit date, care_status, note) after explicit confirmation.",
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=UpdatePatientRecordNotesInput,
        output_schema=UpdatePatientRecordNotesOutput,
        action_class="SENSITIVE_WRITE",
        permission_requirements="ASHA worker assigned patient only; confirmation mandatory; never diagnoses or alters ML scores.",
        confirmation_required=True,
        validation_rules=("valid assigned patient_id", "explicit confirmation mandatory"),
        audit_requirements="Log patient_id and version increment without clinical note body.",
    )

    def run(
        self,
        validated_input: UpdatePatientRecordNotesInput,
        context: ToolExecutionContext,
    ) -> UpdatePatientRecordNotesOutput:
        pid = context.resolved_patient_id or validated_input.patient_id
        adapter = context.resolve_adapter()
        updated = adapter.update_patient_record_notes(
            actor=context.identity.actor,
            patient_id=pid,
            next_visit=validated_input.next_visit,
            care_status=validated_input.care_status,
            coordination_note=validated_input.coordination_note,
            expected_version=validated_input.expected_version,
            supervisor_explicitly_authorized=context.identity.supervisor_explicitly_authorized,
        )
        return UpdatePatientRecordNotesOutput(
            patient_id=updated.patient_id,
            next_visit=updated.next_visit,
            care_status=updated.care_status,
            version=updated.version,
            sync_status=updated.sync_status,
        )
