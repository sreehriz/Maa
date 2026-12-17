"""Provider-independent authentication interfaces and security exceptions."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal

from ml.integration.schemas.common_types import AccessActorContext

AuthEnvironment = Literal["development", "staging", "production"]
AuthMethod = Literal["dev_only_hmac", "oidc_jwt"]


class AuthConfigurationError(RuntimeError):
    """Raised when auth configuration is missing, insecure, or forbidden in production."""


class AuthAuthenticationError(RuntimeError):
    """Raised when bearer tokens, signatures, or sessions are invalid/expired/revoked."""

    def __init__(self, message: str, *, status_code: int = 401) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class AuthCapabilities:
    """Non-secret metadata describing active authentication posture."""

    provider_name: str
    environment: AuthEnvironment
    configured: bool
    is_production_provider: bool
    production_idp_integrated: bool
    dev_session_endpoint_enabled: bool
    supports_refresh_tokens: bool


@dataclass(frozen=True)
class AuthenticatedSessionContext:
    """Authoritative server-verified caller identity separate from orchestration logic."""

    actor: AccessActorContext
    session_id: str
    auth_method: AuthMethod
    issued_at: int
    expires_at: int
    supervisor_explicitly_authorized: bool = False
    role_version: int = 1


@dataclass(frozen=True)
class IssuedTokenPair:
    """Token issuance envelope separating volatile tokens cleanly from persistent storage."""

    access_token: str
    token_type: str
    expires_in_seconds: int
    session_id: str
    role: str
    actor_id: str
    refresh_token: str | None = None
    refresh_expires_in_seconds: int | None = None
    auth_provider: str = "dev_only_hmac"
    dev_only_auth_adapter: bool = True
    server_assigned_patient_count: int = 0
    security_notice: str = ""


class AuthProvider(ABC):
    """Abstract authentication provider implemented by Dev or Production IdP adapters."""

    @abstractmethod
    def capabilities(self) -> AuthCapabilities:
        """Return sanitized auth provider capabilities without exposing signing secrets."""

    @abstractmethod
    def allows_dev_session_endpoint(self) -> bool:
        """Return True strictly in development when dev session minting is explicitly enabled."""

    @abstractmethod
    def verify_access_token(self, token: str) -> AuthenticatedSessionContext:
        """Validate token signature, expiry, session revocation, and live role/assignments."""

    @abstractmethod
    def revoke_session(self, session_id: str, actor_id: str | None = None) -> bool:
        """Invalidate an active session on logout or security revocation."""

    @abstractmethod
    def revoke_all_actor_sessions(self, actor_id: str) -> int:
        """Invalidate every active session belonging to actor_id (e.g., on role change)."""

    @abstractmethod
    def refresh_session(self, refresh_token: str) -> IssuedTokenPair:
        """Validate single-use refresh token, detect replay, and rotate tokens safely."""
