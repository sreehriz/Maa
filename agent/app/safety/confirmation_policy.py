"""Scoped confirmation token verification for SENSITIVE_WRITE and EXTERNAL_ACTION tools."""

from __future__ import annotations

import hashlib
import json
import time
from typing import Any, Callable

from agent.app.core.conversation_context import ConversationSession, PendingActionRecord


class ConfirmationPolicy:
    """Binds single-use, expiring confirmation tokens to actor, session, tool, and arguments."""

    def __init__(
        self,
        *,
        token_ttl_seconds: float = 600.0,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._token_ttl_seconds = max(1.0, float(token_ttl_seconds))
        self._clock = clock or time.time

    @staticmethod
    def build_token(
        *,
        conversation_id: str,
        actor_id: str,
        tool_name: str,
        arguments: dict[str, Any],
    ) -> str:
        canonical = json.dumps(
            {
                "conversation_id": conversation_id,
                "actor_id": actor_id,
                "tool_name": tool_name,
                "arguments": arguments,
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]
        return f"conf-{digest}"

    def create_pending_action(
        self,
        *,
        session: ConversationSession,
        tool_name: str,
        arguments: dict[str, Any],
        action_class: str,
        summary: str,
    ) -> PendingActionRecord:
        """Create and attach pending action confirmation to the owner's session."""
        token = self.build_token(
            conversation_id=session.conversation_id,
            actor_id=session.owner_actor_id,
            tool_name=tool_name,
            arguments=arguments,
        )
        pending = PendingActionRecord(
            confirmation_token=token,
            tool_name=tool_name,
            arguments=dict(arguments),
            action_class=action_class,
            summary=summary,
            expires_at_epoch=self._clock() + self._token_ttl_seconds,
        )
        session.pending_action = pending
        return pending

    def verify_confirmation(
        self,
        *,
        session: ConversationSession,
        provided_token: str | None,
    ) -> PendingActionRecord | None:
        """Verify confirmation token matches pending action and has not expired."""
        if not provided_token or session.pending_action is None:
            return None
        if self._clock() > session.pending_action.expires_at_epoch:
            session.pending_action = None
            return None
        if session.pending_action.confirmation_token != provided_token.strip():
            return None
        return session.pending_action
