"""Privacy-conscious audit event models and in-memory sink."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class AgentAuditEvent(BaseModel):
    """PII-free audit event recording orchestrator, safety, and tool decisions."""

    model_config = ConfigDict(extra="forbid")

    timestamp_utc: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    conversation_id: str
    actor_id: str
    actor_role: str
    agent_type: str
    tool_name: str | None = None
    action_classification: str
    execution_status: Literal[
        "completed",
        "awaiting_confirmation",
        "clarification_requested",
        "blocked",
        "denied",
        "error",
        "unavailable",
    ]
    confirmation_status: Literal[
        "not_required",
        "pending",
        "confirmed",
        "rejected",
    ] = "not_required"
    safety_escalation_status: Literal["none", "escalated", "policy_enforced"] = "none"


class AuditLogger:
    """Collects redacted audit events without storing raw text, phones, or vitals."""

    def __init__(self) -> None:
        self._events: list[AgentAuditEvent] = []

    def record(self, event: AgentAuditEvent) -> AgentAuditEvent:
        """Store an audit event after verifying strict schema compliance."""
        self._events.append(event)
        return event

    def list_events(self) -> list[AgentAuditEvent]:
        """Return shallow copy of recorded redacted audit events."""
        return list(self._events)
