"""Base declarative configuration separating role agents cleanly."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class RoleAgentConfig:
    """Strict declarative boundary for a MOTHER role assistant."""

    agent_type: str
    portal_name: str
    allowed_actor_roles: tuple[str, ...]
    allowed_tool_names: tuple[str, ...]
    system_policy_summary: str
    supports_supervisor_delegation: bool = False
