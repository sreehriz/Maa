"""Registered read-only ML risk & cohort screening tools for ASHA Worker Assistant."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from agent.app.core.ml_bridge import AgentMlRiskBridge
from agent.app.tools.base_tool import BaseTool, ToolExecutionContext, ToolSpecification


def _resolve_ml_bridge(context: ToolExecutionContext) -> AgentMlRiskBridge:
    if getattr(context, "ml_bridge", None) is not None:
        return context.ml_bridge
    return AgentMlRiskBridge()


class GetCohortRiskStatusInput(BaseModel):
    """Input schema for assigned cohort ML & clinical warning overview."""

    model_config = ConfigDict(extra="forbid")

    filter_mode: Literal[
        "all",
        "high_risk",
        "flagged",
        "incomplete_or_outdated",
        "pending_followup",
    ] = "all"
    query: str | None = Field(default=None, max_length=80)
    limit: int = Field(default=15, ge=1, le=30)
    supervisor_explicitly_authorized: bool = False


class CohortRiskStatusOutput(BaseModel):
    """Cohort ML overview clearly separating clinical flags, ML predictions & data gaps."""

    model_config = ConfigDict(extra="forbid")

    total_assigned_evaluated: int
    matched_count: int
    clinical_warning_count: int
    ml_high_risk_count: int
    ml_mid_risk_count: int
    incomplete_data_count: int
    outdated_data_count: int
    ordered_patient_ids: list[str]
    patients: list[dict[str, Any]]
    prediction_timestamp_utc: str
    experimental_disclaimer: str


class GetCohortRiskStatusTool(BaseTool):
    """Screen all assigned mothers through experimental Model 1 & Model 2 ML services."""

    spec = ToolSpecification(
        name="get_cohort_risk_status",
        description=(
            "Review risk status across assigned mothers by combining recorded clinical warning "
            "indicators, data completeness/freshness checks, and experimental ML Model 1 & Model 2 "
            "screening outputs."
        ),
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=GetCohortRiskStatusInput,
        output_schema=CohortRiskStatusOutput,
        action_class="READ",
        permission_requirements="ASHA worker assigned cohort only; Supervisor requires explicit authorization.",
        confirmation_required=False,
        validation_rules=(
            "Enforces adapter-level ASHA assignment boundaries.",
            "Separates clinical warning indicators, missing/outdated inputs, and experimental ML predictions.",
        ),
        audit_requirements="Log cohort ML screening read event without PHI leakage.",
    )

    def run(
        self,
        validated_input: GetCohortRiskStatusInput,
        context: ToolExecutionContext,
    ) -> CohortRiskStatusOutput:
        adapter = context.resolve_adapter()
        bridge = _resolve_ml_bridge(context)
        result = bridge.evaluate_cohort_risk_overview(
            actor=context.identity.actor,
            adapter=adapter,
            filter_mode=validated_input.filter_mode,
            query=validated_input.query,
            limit=validated_input.limit,
            supervisor_explicitly_authorized=validated_input.supervisor_explicitly_authorized,
        )
        return CohortRiskStatusOutput(**result)


class GetPatientMlRiskInput(BaseModel):
    """Input schema for individual assigned mother ML risk explanation."""

    model_config = ConfigDict(extra="forbid")

    patient_id: str | None = Field(default=None, min_length=2, max_length=20)
    supervisor_explicitly_authorized: bool = False


class PatientMlRiskOutput(BaseModel):
    """Structured explanation distinguishing recorded vitals, clinical flags, gaps & ML."""

    model_config = ConfigDict(extra="forbid")

    patient_id: str
    patient_name: str
    village: str = ""
    gestational_week: int | None = None
    trimester: str | None = None
    care_status: str
    next_visit: str
    recorded_measurements: dict[str, Any]
    measured_at_utc: str | None = None
    measurements_are_outdated: bool
    data_is_synthetic: bool
    recorded_clinical_warnings: list[str]
    pending_followup_reminders: list[str]
    missing_fields: list[str]
    model_1_prediction: dict[str, Any]
    model_2_prediction: dict[str, Any]
    top_contributing_recorded_factors: list[str]
    recommended_asha_next_steps: list[str]
    prediction_timestamp_utc: str
    experimental_disclaimer: str


class GetPatientMlRiskTool(BaseTool):
    """Run experimental ML screening and return non-diagnostic explanation for one mother."""

    spec = ToolSpecification(
        name="get_patient_ml_risk",
        description=(
            "Inspect why a specific assigned mother is flagged or evaluate her experimental ML "
            "risk predictions (Model 1 high-risk screening and Model 2 maternal vital risk), "
            "explicitly reporting recorded measurements, missing fields, staleness, and warning indicators."
        ),
        allowed_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
        input_schema=GetPatientMlRiskInput,
        output_schema=PatientMlRiskOutput,
        action_class="READ",
        permission_requirements="ASHA worker must be assigned to target patient_id; no unassigned access.",
        confirmation_required=False,
        validation_rules=(
            "PermissionGateway + ApplicationDataAdapter revalidate patient assignment before reading or scoring.",
            "Missing vitals remain reported as missing_fields and are never fabricated.",
        ),
        audit_requirements="Log patient ML risk read event cleanly.",
    )

    def run(
        self,
        validated_input: GetPatientMlRiskInput,
        context: ToolExecutionContext,
    ) -> PatientMlRiskOutput:
        target_pid = context.resolved_patient_id or validated_input.patient_id
        if not target_pid:
            raise ValueError("Which assigned mother's risk status should I inspect? Please provide her patient ID.")
        adapter = context.resolve_adapter()
        bridge = _resolve_ml_bridge(context)
        result = bridge.evaluate_patient_risk(
            actor=context.identity.actor,
            adapter=adapter,
            patient_id=target_pid,
            supervisor_explicitly_authorized=validated_input.supervisor_explicitly_authorized,
        )
        return PatientMlRiskOutput(**result)
