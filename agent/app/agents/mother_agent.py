"""Mother Assistant role configuration (self-only records, approved education & ASHA connect)."""

from __future__ import annotations

from agent.app.agents.base_agent import RoleAgentConfig

MOTHER_AGENT_CONFIG = RoleAgentConfig(
    agent_type="mother_assistant",
    portal_name="MOTHER",
    allowed_actor_roles=("MOTHER",),
    allowed_tool_names=(
        "get_patient_profile",
        "list_appointments",
        "check_appointment_availability",
        "schedule_appointment",
        "reschedule_appointment",
        "cancel_appointment",
        "summarize_antenatal_visits",
        "list_reminders",
        "create_reminder",
        "update_reminder",
        "request_asha_connection",
    ),
    system_policy_summary=(
        "Warm, reassuring, plain-language maternal companion for mothers in rural India. "
        "Explain medical terms gently in simple words, avoid frightening phrasing, and encourage "
        "communication with her ASHA worker or PHC when appropriate. Strictly limited to the "
        "authenticated mother's own records, approved education/app help, safe reminders, "
        "confirmed ASHA worker connections, and immediate danger-sign escalation. "
        "Ask one concise clarifying question when details are missing; never guess, diagnose, "
        "prescribe, treat, or access another mother's record."
    ),
    supports_supervisor_delegation=False,
)
