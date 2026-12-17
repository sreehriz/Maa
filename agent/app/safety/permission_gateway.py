"""Trusted application permission gateway reusing Phase 5A RBAC contracts."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Literal

from ml.integration.schemas.common_types import AccessActorContext
from ml.integration.services.permissions import check_patient_access

PortalType = Literal["MOTHER", "ASHA_PORTAL"]


@dataclass(frozen=True)
class TrustedActorIdentity:
    """Authenticated caller identity resolved strictly by the host application."""

    actor: AccessActorContext
    portal: PortalType
    supervisor_explicitly_authorized: bool = False


class PermissionGateway:
    """Enforces portal-role consistency, non-implicit supervisor access, and record scoping."""

    def validate_session_actor(
        self,
        identity: TrustedActorIdentity | None,
    ) -> tuple[bool, str]:
        """Verify authenticated caller matches portal and explicit supervisor authorization."""
        if identity is None or not identity.actor.actor_id.strip():
            return False, "Authentication required to interact with MOTHER Assistant."

        actor = identity.actor
        if identity.portal == "MOTHER" and actor.role != "MOTHER":
            return False, "Portal mismatch: non-mother role cannot enter Mother Assistant."

        if identity.portal == "ASHA_PORTAL" and actor.role == "MOTHER":
            return False, "Access denied: Mother accounts cannot enter the ASHA Worker Assistant."

        if actor.role in ("SUPERVISOR", "ADMIN") and not identity.supervisor_explicitly_authorized:
            return (
                False,
                "Access denied: Supervisor/Admin permissions are never granted implicitly "
                "from ASHA portal membership without explicit server authorization.",
            )

        return True, "authorized"

    def check_tool_role(
        self,
        *,
        identity: TrustedActorIdentity,
        tool_allowed_roles: Iterable[str],
    ) -> tuple[bool, str]:
        """Verify caller's trusted role is allowed to invoke the tool."""
        if identity.actor.role in ("SUPERVISOR", "ADMIN") and not identity.supervisor_explicitly_authorized:
            return False, "Supervisor permission not explicitly authorized."

        if identity.actor.role not in tuple(tool_allowed_roles):
            return (
                False,
                f"Access denied: role '{identity.actor.role}' is not permitted to run this tool.",
            )
        return True, "authorized"

    def resolve_and_authorize_patient(
        self,
        *,
        identity: TrustedActorIdentity,
        requested_patient_id: str | None,
        session_active_patient_id: str | None = None,
    ) -> tuple[bool, str | None, str]:
        """Resolve authoritative patient_id strictly from trusted actor scope.

        Never trusts role, user ID, or patient ownership claimed by the LLM.
        """
        actor = identity.actor

        if actor.role == "MOTHER":
            # A Mother is ALWAYS restricted to her own actor_id even if LLM proposes another patient_id.
            if requested_patient_id and requested_patient_id.strip().upper() != actor.actor_id.strip().upper():
                return (
                    False,
                    None,
                    "Access denied: mothers may only access their own maternal records.",
                )
            return True, actor.actor_id.strip().upper(), "authorized"

        target_id = (requested_patient_id or session_active_patient_id or "").strip().upper()
        if not target_id:
            return False, None, "Target patient identifier is required."

        allowed, reason = check_patient_access(actor, target_id)
        if not allowed:
            return False, None, reason
        return True, target_id, "authorized"
