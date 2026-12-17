"""FastAPI entrypoint for MOTHER Agentic AI & Session Security APIs."""

from __future__ import annotations

from fastapi import FastAPI

from agent.app.api.assistant_routes import build_assistant_router
from agent.app.api.auth_routes import build_auth_router
from agent.app.auth.auth_factory import create_auth_provider_from_env
from agent.app.auth.base_auth import AuthProvider
from agent.app.core.orchestrator import AgentOrchestrator
from ml.api.auth import PatientAssignmentRegistry


def create_agent_app(
    *,
    orchestrator: AgentOrchestrator | None = None,
    assignment_registry: PatientAssignmentRegistry | None = None,
    auth_provider: AuthProvider | None = None,
) -> FastAPI:
    """Create FastAPI app hosting /api/auth/* and /api/assistant/* endpoints."""
    registry = assignment_registry or PatientAssignmentRegistry()
    active_auth = auth_provider or create_auth_provider_from_env(
        assignment_registry=registry
    )
    app = FastAPI(
        title="MOTHER Agentic AI API (Stage 2.5)",
        version="0.2.5-stage2.5",
        description=(
            "Modular multilingual maternal healthcare orchestration contracts with "
            "fail-closed auth selection, session revocation, and token rotation."
        ),
    )
    app.include_router(build_auth_router(active_auth))
    app.include_router(
        build_assistant_router(
            orchestrator=orchestrator,
            assignment_registry=registry,
            auth_provider=active_auth,
        )
    )
    return app


app = create_agent_app()
