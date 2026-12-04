"""Strict Pydantic request models for Mother Phase 5B ML API endpoints."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from ml.integration.schemas.common_types import ActorRole


class DevSessionRequest(BaseModel):
    """Development-only session token request from an authenticated portal user."""

    model_config = ConfigDict(extra="forbid")

    role: ActorRole
    actor_id: str = Field(..., min_length=1, max_length=64)


class PredictionRequestPayload(BaseModel):
    """Shared strict request envelope rejecting spoofed RBAC/assignment fields."""

    model_config = ConfigDict(extra="forbid")

    patient_id: str = Field(..., min_length=1, max_length=64)
    features: dict[str, Any] = Field(default_factory=dict)
    units: dict[str, str] | None = None
    reported_danger_signs: list[str] = Field(default_factory=list)
    allow_synthetic_demo: bool = False
