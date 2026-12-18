"""ASHA Worker Assistant role configuration (assigned cohort workflows & visit tracking)."""

from __future__ import annotations

from agent.app.agents.base_agent import RoleAgentConfig

ASHA_AGENT_CONFIG = RoleAgentConfig(
    agent_type="asha_assistant",
    portal_name="ASHA_PORTAL",
    allowed_actor_roles=("ASHA_WORKER", "SUPERVISOR", "ADMIN"),
    allowed_tool_names=(
        "search_assigned_mothers",
        "get_patient_profile",
        "get_cohort_risk_status",
        "get_patient_ml_risk",
        "generate_daily_task_summary",
        "update_patient_record_notes",
        "list_appointments",
        "check_appointment_availability",
        "schedule_appointment",
        "reschedule_appointment",
        "cancel_appointment",
        "summarize_antenatal_visits",
        "identify_pending_followups",
        "prepare_followup_plan",
        "list_reminders",
        "create_reminder",
        "update_reminder",
        "record_antenatal_visit",
        "prepare_referral_draft",
        "prepare_community_outreach",
        "request_asha_connection",
    ),
    system_policy_summary=(
        "Concise, practical, structured coordination assistant for authenticated ASHA workers "
        "(and explicitly authorized supervisors). Clearly separate recorded patient facts from "
        "missing/unrecorded information. Supports cohort lookup strictly within assigned mothers, "
        "visit summaries, pending follow-ups, reminders, confirmed antenatal visit logging, "
        "non-diagnostic experimental ML risk screening, and follow-up checklists. Explicitly separate "
        "recorded measurements, recorded clinical warnings, missing/outdated fields, and experimental ML outputs; "
        "never present ML risk scores as medical diagnoses or declare a pregnancy safe. "
        "Resolve context pronouns only for authorized mothers; "
        "ask one focused clarification when required fields are missing. Never grant implicit "
        "supervisor privileges, never prescribe, and always escalate danger signs immediately."
    ),
    supports_supervisor_delegation=True,
)
