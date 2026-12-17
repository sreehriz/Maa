"""FastAPI endpoints exposing Clinical Knowledge Inventory & Reviewer Workflow (Stage 4.3)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from agent.app.auth.auth_factory import create_auth_provider_from_env
from agent.app.auth.base_auth import AuthProvider, AuthenticatedSessionContext
from agent.app.knowledge.governance import ClinicalApprovalWorkflowService
from agent.app.knowledge.ingestion import KnowledgeGovernanceError
from agent.app.knowledge.knowledge_models import ClinicalReviewDecisionRequest
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.api.auth import PatientAssignmentRegistry, make_current_session_dependency


def build_clinical_governance_router(
    *,
    workflow_service: ClinicalApprovalWorkflowService | None = None,
    assignment_registry: PatientAssignmentRegistry | None = None,
    auth_provider: AuthProvider | None = None,
) -> APIRouter:
    """Create FastAPI router strictly enforcing explicit reviewer authorization."""
    service = workflow_service or ClinicalApprovalWorkflowService()
    registry = assignment_registry or PatientAssignmentRegistry()
    active_auth = auth_provider or create_auth_provider_from_env(
        assignment_registry=registry
    )
    get_current_session = make_current_session_dependency(active_auth)

    router = APIRouter(
        prefix="/api/clinical-governance",
        tags=["MOTHER Clinical Knowledge Governance"],
    )

    @router.get("/inventory")
    def get_governance_inventory(
        session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        identity = TrustedActorIdentity(
            actor=session_ctx.actor,
            portal="ASHA_PORTAL",
            supervisor_explicitly_authorized=session_ctx.supervisor_explicitly_authorized,
        )
        try:
            return service.get_inventory(identity=identity)
        except PermissionError as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=str(exc),
            ) from exc

    @router.post("/review")
    def submit_governance_review(
        body: ClinicalReviewDecisionRequest,
        session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        identity = TrustedActorIdentity(
            actor=session_ctx.actor,
            portal="ASHA_PORTAL",
            supervisor_explicitly_authorized=session_ctx.supervisor_explicitly_authorized,
        )
        try:
            updated_doc, audit_entry = service.submit_review_decision(
                identity=identity,
                request=body,
            )
        except PermissionError as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=str(exc),
            ) from exc
        except KeyError as exc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=str(exc),
            ) from exc
        except KnowledgeGovernanceError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc

        return {
            "document": updated_doc.model_dump(),
            "audit_entry": audit_entry.model_dump(),
        }

    return router
