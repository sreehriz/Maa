"""Server-side session lifecycle endpoints (/api/auth/health, /logout, /refresh)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field

from agent.app.auth.base_auth import (
    AuthAuthenticationError,
    AuthProvider,
    AuthenticatedSessionContext,
)
from ml.api.auth import make_current_session_dependency


class RefreshTokenApiRequest(BaseModel):
    """Single-use refresh token rotation payload."""

    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(..., min_length=8, max_length=256)


def build_auth_router(auth_provider: AuthProvider) -> APIRouter:
    """Create FastAPI router for session health, logout revocation, and refresh rotation."""
    get_current_session = make_current_session_dependency(auth_provider)
    router = APIRouter(prefix="/api/auth", tags=["MOTHER Session Security"])

    @router.get("/health")
    def get_auth_health() -> dict[str, Any]:
        caps = auth_provider.capabilities()
        return {
            "provider_name": caps.provider_name,
            "environment": caps.environment,
            "configured": caps.configured,
            "is_production_provider": caps.is_production_provider,
            "production_idp_integrated": caps.production_idp_integrated,
            "dev_session_endpoint_enabled": caps.dev_session_endpoint_enabled,
            "supports_refresh_tokens": caps.supports_refresh_tokens,
        }

    @router.post("/logout")
    def logout_current_session(
        session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        revoked = auth_provider.revoke_session(
            session_ctx.session_id,
            actor_id=session_ctx.actor.actor_id,
        )
        return {
            "logged_out": True,
            "session_revoked": revoked,
        }

    @router.post("/refresh")
    def refresh_current_session(body: RefreshTokenApiRequest) -> dict[str, Any]:
        try:
            rotated = auth_provider.refresh_session(body.refresh_token)
        except AuthAuthenticationError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=str(exc),
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc
        return {
            "access_token": rotated.access_token,
            "token_type": rotated.token_type,
            "expires_in_seconds": rotated.expires_in_seconds,
            "refresh_token": rotated.refresh_token,
            "refresh_expires_in_seconds": rotated.refresh_expires_in_seconds,
            "session_id": rotated.session_id,
            "role": rotated.role,
            "actor_id": rotated.actor_id,
            "auth_provider": rotated.auth_provider,
        }

    return router
