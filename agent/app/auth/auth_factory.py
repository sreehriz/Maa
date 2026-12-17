"""Fail-closed authentication factory separating development and production auth cleanly."""

from __future__ import annotations

import os
from typing import Mapping

from agent.app.auth.base_auth import (
    AuthConfigurationError,
    AuthEnvironment,
    AuthProvider,
)
from agent.app.auth.session_manager import SessionSecurityManager
from ml.api.auth import (
    DevOnlyAuthAdapter,
    PatientAssignmentRegistry,
    get_default_session_manager,
)


def create_auth_provider_from_env(
    environ: Mapping[str, str] | None = None,
    *,
    assignment_registry: PatientAssignmentRegistry | None = None,
    session_manager: SessionSecurityManager | None = None,
) -> AuthProvider:
    """Resolve active AuthProvider cleanly, failing closed in staging/production."""
    env = os.environ if environ is None else environ
    raw_env = env.get("MOTHER_ENV", "development").strip().lower()
    if raw_env not in ("development", "staging", "production"):
        raise AuthConfigurationError(
            f"Unsupported MOTHER_ENV='{raw_env}'. Expected development, staging, or production."
        )
    environment: AuthEnvironment = raw_env  # type: ignore[assignment]

    raw_provider = env.get("MOTHER_AUTH_PROVIDER", "").strip().lower()
    enable_dev_flag = env.get("MOTHER_ENABLE_DEV_AUTH", "").strip().lower()

    if environment in ("production", "staging"):
        if enable_dev_flag in ("true", "1", "yes"):
            raise AuthConfigurationError(
                "Security violation: MOTHER_ENABLE_DEV_AUTH cannot be enabled in production or staging."
            )
        if not raw_provider or raw_provider in ("unconfigured", "dev", "dev_only_hmac"):
            raise AuthConfigurationError(
                "Production/staging deployment requires MOTHER_AUTH_PROVIDER=oidc_jwt; "
                "development authentication is strictly blocked."
            )

    if not raw_provider:
        raw_provider = "dev_only_hmac"

    registry = assignment_registry or PatientAssignmentRegistry()
    sessions = session_manager or get_default_session_manager()

    if raw_provider == "dev_only_hmac":
        if environment != "development":
            raise AuthConfigurationError(
                "dev_only_hmac authentication is strictly prohibited outside MOTHER_ENV=development."
            )
        secret_override = env.get("MOTHER_ML_DEV_AUTH_SECRET", "").strip()
        return DevOnlyAuthAdapter(
            registry=registry,
            session_manager=sessions,
            **( {"secret": secret_override} if secret_override else {} ),
        )

    if raw_provider == "oidc_jwt":
        from agent.app.auth.oidc_provider import OidcJwtAuthProvider

        return OidcJwtAuthProvider(
            environment=environment,
            issuer=env.get("MOTHER_OIDC_ISSUER", ""),
            audience=env.get("MOTHER_OIDC_AUDIENCE", ""),
            public_key_pem=env.get("MOTHER_OIDC_PUBLIC_KEY_PEM", ""),
            jwks_url=env.get("MOTHER_OIDC_JWKS_URL", ""),
            assignment_registry=registry,
            session_manager=sessions,
        )

    raise AuthConfigurationError(
        f"Unsupported MOTHER_AUTH_PROVIDER='{raw_provider}'. Supported: dev_only_hmac (dev only), oidc_jwt."
    )
