"""Production OIDC / RS256-ES256 JWT verification adapter (PyJWT + cryptography)."""

from __future__ import annotations

import uuid
from typing import Any

import jwt
from jwt import InvalidTokenError

from agent.app.auth.base_auth import (
    AuthAuthenticationError,
    AuthCapabilities,
    AuthConfigurationError,
    AuthEnvironment,
    AuthenticatedSessionContext,
    AuthProvider,
    IssuedTokenPair,
)
from agent.app.auth.session_manager import SessionSecurityManager
from ml.api.auth import PatientAssignmentRegistry
from ml.integration.schemas.common_types import AccessActorContext


class OidcJwtAuthProvider(AuthProvider):
    """Verifies asymmetrically signed OIDC JWT bearer tokens against configured issuer/keys."""

    def __init__(
        self,
        *,
        environment: AuthEnvironment,
        issuer: str,
        audience: str,
        public_key_pem: str | None = None,
        jwks_url: str | None = None,
        assignment_registry: PatientAssignmentRegistry | None = None,
        session_manager: SessionSecurityManager | None = None,
        algorithms: tuple[str, ...] = ("RS256", "ES256"),
    ) -> None:
        if not issuer.strip() or not audience.strip():
            raise AuthConfigurationError(
                "OIDC issuer and audience are mandatory for oidc_jwt auth provider."
            )
        if not (public_key_pem and public_key_pem.strip()) and not (
            jwks_url and jwks_url.strip().startswith("https://")
        ):
            raise AuthConfigurationError(
                "oidc_jwt provider requires either MOTHER_OIDC_PUBLIC_KEY_PEM or an HTTPS MOTHER_OIDC_JWKS_URL."
            )
        self._environment = environment
        self._issuer = issuer.strip()
        self._audience = audience.strip()
        self._public_key_pem = public_key_pem.strip() if public_key_pem else None
        self._jwks_url = jwks_url.strip() if jwks_url else None
        self._algorithms = list(algorithms)
        self.registry = assignment_registry or PatientAssignmentRegistry()
        self.session_manager = session_manager or SessionSecurityManager()

    def capabilities(self) -> AuthCapabilities:
        return AuthCapabilities(
            provider_name="oidc_jwt",
            environment=self._environment,
            configured=True,
            is_production_provider=True,
            production_idp_integrated=bool(self._jwks_url),
            dev_session_endpoint_enabled=False,
            supports_refresh_tokens=False,
        )

    def allows_dev_session_endpoint(self) -> bool:
        return False

    def verify_access_token(self, token: str) -> AuthenticatedSessionContext:
        if not self._public_key_pem:
            raise AuthAuthenticationError(
                "Live JWKS key fetch is not provisioned in offline/stage 2.5 runtime.",
                status_code=503,
            )
        try:
            claims: dict[str, Any] = jwt.decode(
                token,
                key=self._public_key_pem,
                algorithms=self._algorithms,
                audience=self._audience,
                issuer=self._issuer,
                options={"require": ["exp", "iat", "sub", "jti"]},
            )
        except InvalidTokenError as exc:
            raise AuthAuthenticationError(
                "Invalid, expired, or untrusted OIDC bearer token."
            ) from exc

        role = str(claims.get("role") or "").strip().upper()
        actor_id = str(claims.get("actor_id") or claims.get("sub") or "").strip()
        session_id = str(claims.get("jti") or "").strip()
        if role not in ("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN") or not actor_id:
            raise AuthAuthenticationError("OIDC token claims missing verified role/actor.")

        exp = int(claims["exp"])
        iat = int(claims["iat"])
        token_role_ver = claims.get("role_version")
        parsed_ver = int(token_role_ver) if token_role_ver is not None else None

        # Register external IdP session idempotent tracking unless already revoked/role-bumped
        with self.session_manager._lock:  # noqa: SLF001
            if session_id not in self.session_manager._sessions:  # noqa: SLF001
                ttl = max(1, exp - iat)
                self.session_manager.register_session(
                    session_id=session_id,
                    actor_id=actor_id,
                    role=role,
                    ttl_seconds=ttl,
                    issue_refresh_token=False,
                )

        self.session_manager.validate_session(
            session_id=session_id,
            expected_actor_id=actor_id,
            expected_role=role,
            token_role_version=parsed_ver,
        )

        # Re-resolve authoritative server patient cohort (never trust JWT claim assignments)
        assigned: tuple[str, ...] = ()
        if role == "ASHA_WORKER":
            assigned = self.registry.get_assigned_patients(actor_id)

        explicit_sup = (
            role in ("SUPERVISOR", "ADMIN")
            and bool(claims.get("supervisor_authorized", False))
        )
        return AuthenticatedSessionContext(
            actor=AccessActorContext(
                role=role,  # type: ignore[arg-type]
                actor_id=actor_id.upper() if role != "MOTHER" or actor_id.upper().startswith("P") else actor_id,
                assigned_patient_ids=assigned,
            ),
            session_id=session_id or f"oidc-{uuid.uuid4().hex[:8]}",
            auth_method="oidc_jwt",
            issued_at=iat,
            expires_at=exp,
            supervisor_explicitly_authorized=explicit_sup,
            role_version=self.session_manager.current_role_version(actor_id),
        )

    def revoke_session(self, session_id: str, actor_id: str | None = None) -> bool:
        return self.session_manager.revoke_session(
            session_id, actor_id=actor_id, reason="logout"
        )

    def revoke_all_actor_sessions(self, actor_id: str) -> int:
        return self.session_manager.revoke_all_for_actor(
            actor_id, reason="actor_revoked"
        )

    def refresh_session(self, refresh_token: str) -> IssuedTokenPair:
        raise AuthAuthenticationError(
            "OIDC refresh tokens must be exchanged directly with the configured external Identity Provider."
        )
