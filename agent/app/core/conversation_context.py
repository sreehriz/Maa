"""User- and conversation-scoped context management preventing cross-user leaks."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

from ml.integration.schemas.common_types import AccessActorContext


@dataclass
class PendingActionRecord:
    """Represents a sensitive/external tool awaiting explicit user confirmation."""

    confirmation_token: str
    tool_name: str
    arguments: dict[str, Any]
    action_class: str
    summary: str
    created_at_utc: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    expires_at_epoch: float = field(default_factory=lambda: time.time() + 600.0)


@dataclass
class PendingClarificationRecord:
    """Tracks an incomplete multi-turn request awaiting missing user parameters."""

    original_intent: str
    tool_name: str
    partial_arguments: dict[str, Any]
    missing_fields: tuple[str, ...]
    asked_field: str
    clarification_question: str
    created_at_utc: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


@dataclass
class ConversationTurn:
    """Single conversational exchange stored inside an owner-isolated session."""

    role: str  # "user" | "assistant"
    text_summary: str
    language_code: str
    intent: str | None = None
    referenced_patient_id: str | None = None
    timestamp_utc: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


@dataclass
class ConversationSession:
    """Isolated conversation state bound strictly to a single authenticated actor."""

    conversation_id: str
    owner_actor_id: str
    owner_role: str
    portal_role: str
    preferred_language: str = "en"
    active_patient_id: str | None = None
    last_patient_list: list[str] = field(default_factory=list)
    last_visit_id: str | None = None
    last_visit_date: str | None = None
    last_appointment_code: str | None = None
    last_appointment_date: str | None = None
    last_appointment_location: str | None = None
    last_topic: str | None = None
    task_state: str | None = None
    pending_action: PendingActionRecord | None = None
    pending_clarification: PendingClarificationRecord | None = None
    last_activity_epoch: float = field(default_factory=time.time)
    turns: list[ConversationTurn] = field(default_factory=list)


class ConversationContextStore:
    """Manages per-user sessions, reference anchors, expiry, and cross-user isolation."""

    def __init__(
        self,
        max_turns_per_session: int = 20,
        session_ttl_seconds: int = 3600,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._sessions: dict[str, ConversationSession] = {}
        self._max_turns = max_turns_per_session
        self._session_ttl_seconds = session_ttl_seconds
        self._clock = clock or time.time

    @staticmethod
    def clear_patient_context(session: ConversationSession) -> None:
        """Clear patient-scoped contextual anchors safely when unauthorized or stale."""
        session.active_patient_id = None
        session.last_patient_list = []
        session.last_visit_id = None
        session.last_visit_date = None
        session.last_appointment_code = None
        session.last_appointment_date = None
        session.last_appointment_location = None
        session.task_state = None

    @staticmethod
    def clear_transient_state(session: ConversationSession) -> None:
        """Reset expired session anchors and pending flows without changing ownership."""
        ConversationContextStore.clear_patient_context(session)
        session.last_topic = None
        session.pending_action = None
        session.pending_clarification = None
        session.turns = []

    def get_or_create_session(
        self,
        *,
        conversation_id: str,
        actor: AccessActorContext,
        portal_role: str,
        default_language: str = "en",
    ) -> ConversationSession:
        """Return session only if owned by the exact same authenticated actor & portal."""
        clean_id = conversation_id.strip()
        if not clean_id:
            raise ValueError("conversation_id must not be empty.")

        now = self._clock()
        existing = self._sessions.get(clean_id)
        if existing is not None:
            if (
                existing.owner_actor_id != actor.actor_id
                or existing.owner_role != actor.role
                or existing.portal_role != portal_role
            ):
                raise PermissionError(
                    "Access denied: conversation context belongs to a different authenticated user or portal."
                )
            if now - existing.last_activity_epoch > self._session_ttl_seconds:
                self.clear_transient_state(existing)
            existing.last_activity_epoch = now
            return existing

        session = ConversationSession(
            conversation_id=clean_id,
            owner_actor_id=actor.actor_id,
            owner_role=actor.role,
            portal_role=portal_role,
            preferred_language=default_language,
            last_activity_epoch=now,
        )
        self._sessions[clean_id] = session
        return session

    def append_turn(
        self,
        session: ConversationSession,
        turn: ConversationTurn,
    ) -> None:
        """Append turn and enforce sliding context window limit."""
        session.turns.append(turn)
        session.last_activity_epoch = self._clock()
        if len(session.turns) > self._max_turns:
            session.turns = session.turns[-self._max_turns :]

    @staticmethod
    def to_redacted_history(session: ConversationSession) -> tuple[dict[str, str], ...]:
        """Build minimal conversation context safe to pass to LLM providers."""
        return tuple(
            {
                "role": t.role,
                "content": t.text_summary,
                "language": t.language_code,
                **({"patient_ref": t.referenced_patient_id} if t.referenced_patient_id else {}),
            }
            for t in session.turns[-8:]
        )

    @staticmethod
    def to_safe_context_summary(
        session: ConversationSession,
        *,
        include_active_patient_id: bool,
    ) -> dict[str, Any]:
        """Provide non-PII session anchors to help LLM resolve follow-up references cleanly."""
        summary: dict[str, Any] = {
            "preferred_language": session.preferred_language,
            "last_topic": session.last_topic,
            "task_state": session.task_state,
            "last_appointment_code": session.last_appointment_code,
            "last_appointment_date": session.last_appointment_date,
            "last_visit_date": session.last_visit_date,
            "has_active_patient_reference": session.active_patient_id is not None,
        }
        if include_active_patient_id and session.active_patient_id:
            summary["active_patient_id"] = session.active_patient_id
        if include_active_patient_id and session.last_patient_list:
            summary["recent_patient_list"] = list(session.last_patient_list[:10])
        if session.pending_clarification is not None:
            summary["pending_clarification"] = {
                "original_intent": session.pending_clarification.original_intent,
                "tool_name": session.pending_clarification.tool_name,
                "asked_field": session.pending_clarification.asked_field,
                "missing_fields": list(session.pending_clarification.missing_fields),
            }
        return {k: v for k, v in summary.items() if v is not None}
