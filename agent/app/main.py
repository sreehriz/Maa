"""FastAPI entrypoint for MOTHER Agentic AI & Session Security APIs."""

from __future__ import annotations

from fastapi import FastAPI

from agent.app.api.assistant_routes import build_assistant_router
from agent.app.api.auth_routes import build_auth_router
from agent.app.api.clinical_governance_routes import build_clinical_governance_router
from agent.app.api.security_middleware import install_api_security
from agent.app.auth.auth_factory import create_auth_provider_from_env
from agent.app.auth.base_auth import AuthProvider
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.knowledge.governance import ClinicalApprovalWorkflowService
from agent.app.knowledge.retrieval import ApprovedKnowledgeRepository
from ml.api.auth import PatientAssignmentRegistry


def create_agent_app(
    *,
    orchestrator: AgentOrchestrator | None = None,
    assignment_registry: PatientAssignmentRegistry | None = None,
    auth_provider: AuthProvider | None = None,
) -> FastAPI:
    """Create FastAPI app hosting /api/auth/*, /api/assistant/*, and /api/clinical-governance/*."""
    registry = assignment_registry or PatientAssignmentRegistry()
    active_auth = auth_provider or create_auth_provider_from_env(
        assignment_registry=registry
    )
    active_orchestrator = orchestrator or AgentOrchestrator()
    repo = (
        active_orchestrator.knowledge_retriever
        if isinstance(
            active_orchestrator.knowledge_retriever, ApprovedKnowledgeRepository
        )
        else None
    )
    app = FastAPI(
        title="MOTHER Agentic AI API (Stage 4.3)",
        version="0.4.3-stage4.3",
        description=(
            "Modular multilingual maternal healthcare orchestration contracts with "
            "fail-closed auth selection, session revocation, token rotation, and clinical governance."
        ),
    )
    app.include_router(build_auth_router(active_auth))
    app.include_router(
        build_assistant_router(
            orchestrator=active_orchestrator,
            assignment_registry=registry,
            auth_provider=active_auth,
        )
    )
    app.include_router(
        build_clinical_governance_router(
            workflow_service=ClinicalApprovalWorkflowService(repository=repo),
            assignment_registry=registry,
            auth_provider=active_auth,
        )
    )
    install_api_security(app)
    return app


app = create_agent_app()
