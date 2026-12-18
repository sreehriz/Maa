"""FastAPI application exposing Mother's separated experimental ML services."""

from __future__ import annotations

import logging
import os
import time
from typing import Any, Callable

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from ml.api.auth import (
    DevOnlyAuthAdapter,
    PatientAssignmentRegistry,
    make_current_actor_dependency,
)
from ml.api.config import ALLOWED_ORIGINS
from ml.api.schemas import DevSessionRequest, PredictionRequestPayload
from ml.integration.schemas.common_types import EXPERIMENTAL_STATUS, AccessActorContext
from ml.integration.services.maternal_risk_service import MaternalRiskService
from ml.integration.services.patient_high_risk_service import PatientHighRiskService

# PII-free HTTP audit logger: never logs request payloads, measurements, or PII.
_API_LOGGER = logging.getLogger("mother.ml.api")


class MlServiceRegistry:
    """Holds independent Model 1 and Model 2 services without leaking server paths."""

    def __init__(
        self,
        *,
        patient_service_factory: Callable[[], Any] = PatientHighRiskService,
        risk_service_factory: Callable[[], Any] = MaternalRiskService,
    ) -> None:
        self._services: dict[str, Any] = {}
        self._unavailable_reasons: dict[str, str] = {}

        for key, factory in (
            ("patient_high_risk_service", patient_service_factory),
            ("maternal_risk_classification_service", risk_service_factory),
        ):
            try:
                self._services[key] = factory()
            except Exception:
                # Never store or forward exception path details to callers
                
                self._unavailable_reasons[key] = "model_artifact_unavailable"

    def get_service(self, service_key: str) -> Any | None:
        """Return loaded service instance or None if startup load failed."""
        return self._services.get(service_key)

    def status_summary(self) -> dict[str, str]:
        """Return sanitized availability flags per model service."""
        return {
            key: ("ready" if key in self._services else "unavailable")
            for key in (
                "patient_high_risk_service",
                "maternal_risk_classification_service",
            )
        }


def _sanitized_model_card(service: Any) -> dict[str, Any]:
    """Extract safe model metadata without filesystem paths."""
    meta = getattr(service, "metadata", {}) or {}
    return {
        "service_name": service.service_name,
        "model_name": service.model_name,
        "model_version": service.model_version,
        "dataset_source": service.dataset_source,
        "selected_algorithm": meta.get("selected_algorithm", "Random Forest"),
        "training_date_utc": meta.get("training_date_utc", "unknown"),
        "feature_names": list(service.feature_order),
        "target_classes": meta.get("target_classes")
        or ["high risk", "low risk", "mid risk"],
        "validation_status": EXPERIMENTAL_STATUS,
        "experimental_flag": True,
        "clinically_validated": False,
        "limitations_notice": service.limitations_notice,
    }


def _unavailable_response(service_name: str) -> JSONResponse:
    return JSONResponse(
        status_code=503,
        content={
            "status": "service_unavailable",
            "service_name": service_name,
            "experimental_flag": True,
            "validation_status": EXPERIMENTAL_STATUS,
            "detail": (
                "Experimental ML model service is currently unavailable. "
                "Standard clinical workflows remain unaffected."
            ),
        },
    )


def _execute_service_prediction(
    *,
    service: Any | None,
    service_name: str,
    body: PredictionRequestPayload,
    actor: AccessActorContext,
) -> JSONResponse:
    if service is None:
        return _unavailable_response(service_name)

    response = service.predict(
        patient_id=body.patient_id.strip().upper(),
        payload=body.features,
        actor=actor,
        units=body.units,
        reported_danger_signs=body.reported_danger_signs,
        allow_synthetic_demo=body.allow_synthetic_demo,
    )
    payload = response.to_dict()

    if response.status == "access_denied":
        return JSONResponse(status_code=403, content=payload)
    if response.status == "invalid_input":
        return JSONResponse(status_code=422, content=payload)
    return JSONResponse(status_code=200, content=payload)


def create_app(
    *,
    service_registry: MlServiceRegistry | None = None,
    assignment_registry: PatientAssignmentRegistry | None = None,
    auth_provider: Any | None = None,
) -> FastAPI:
    """Create the configured Mother Phase 5B FastAPI application."""
    app = FastAPI(
        title="Mother Experimental ML Screening API",
        version="0.5.0-experimental",
        description=(
            "Experimental, non-diagnostic ML screening API for Mother. "
            "Models are not clinically validated and never override clinical danger-sign protocols."
        ),
    )

    try:
        from agent.app.api.security_middleware import install_api_security

        install_api_security(app, include_cors=True)
    except ImportError:
        from fastapi.middleware.cors import CORSMiddleware

        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(ALLOWED_ORIGINS),
            allow_credentials=False,
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type"],
        )

    registry = assignment_registry or PatientAssignmentRegistry()
    if auth_provider is not None:
        active_auth = auth_provider
    else:
        try:
            from agent.app.auth.auth_factory import create_auth_provider_from_env

            active_auth = create_auth_provider_from_env(assignment_registry=registry)
        except ImportError:
            active_auth = DevOnlyAuthAdapter(registry=registry)
    get_current_actor = make_current_actor_dependency(active_auth)
    ml_services = service_registry or MlServiceRegistry()

    @app.middleware("http")
    async def pii_safe_request_logging(request: Request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        _API_LOGGER.info(
            "method=%s path=%s status=%s duration_ms=%s",
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
        return response

    @app.get("/api/ml/health")
    def get_ml_health() -> dict[str, Any]:
        """Sanitized service readiness status."""
        service_states = ml_services.status_summary()
        all_ready = all(state == "ready" for state in service_states.values())
        auth_caps = active_auth.capabilities()
        return {
            "status": "ok" if all_ready else "degraded",
            "services": service_states,
            "experimental_flag": True,
            "clinically_validated": False,
            "validation_status": EXPERIMENTAL_STATUS,
            "auth_mode": auth_caps.provider_name,
        }

    @app.get("/api/ml/models")
    def get_ml_models() -> dict[str, Any]:
        """Return isolated metadata and clinical limitation notices for each model."""
        models: list[dict[str, Any]] = []
        unavailable: list[str] = []
        for key in (
            "patient_high_risk_service",
            "maternal_risk_classification_service",
        ):
            svc = ml_services.get_service(key)
            if svc is not None:
                models.append(_sanitized_model_card(svc))
            else:
                unavailable.append(key)

        return {
            "experimental_flag": True,
            "clinically_validated": False,
            "validation_status": EXPERIMENTAL_STATUS,
            "models": models,
            "unavailable_services": unavailable,
        }

    @app.post("/api/ml/dev-auth/session")
    def create_dev_session(body: DevSessionRequest) -> dict[str, Any]:
        """Development-only bearer token adapter; disabled in non-development deployments."""
        if not active_auth.allows_dev_session_endpoint() or not hasattr(
            active_auth, "issue_session_token"
        ):
            raise HTTPException(
                status_code=403,
                detail="Development authentication endpoint is disabled outside development mode.",
            )
        return active_auth.issue_session_token(
            role=body.role,
            actor_id=body.actor_id,
        )

    @app.post("/api/ml/patient-high-risk/predict")
    def predict_patient_high_risk(
        body: PredictionRequestPayload,
        actor: AccessActorContext = Depends(get_current_actor),
    ) -> JSONResponse:
        """Run Service A (Patient High-Risk Prediction) independently."""
        service = ml_services.get_service("patient_high_risk_service")
        return _execute_service_prediction(
            service=service,
            service_name="patient_high_risk_service",
            body=body,
            actor=actor,
        )

    @app.post("/api/ml/maternal-risk/predict")
    def predict_maternal_risk(
        body: PredictionRequestPayload,
        actor: AccessActorContext = Depends(get_current_actor),
    ) -> JSONResponse:
        """Run Service B (Maternal Health Risk Classification) independently."""
        service = ml_services.get_service("maternal_risk_classification_service")
        return _execute_service_prediction(
            service=service,
            service_name="maternal_risk_classification_service",
            body=body,
            actor=actor,
        )

    # Mount Stage 1-4.3 MOTHER Agent Assistant, Clinical Governance & Session Security routes
    try:
        from agent.app.api.assistant_routes import build_assistant_router
        from agent.app.api.auth_routes import build_auth_router
        from agent.app.api.clinical_governance_routes import (
            build_clinical_governance_router,
        )
        from agent.app.core.orchestrator import AgentOrchestrator
        from agent.app.data.dev_seed import (
            build_dev_synthetic_clinic_store,
            seed_dev_clinic_sqlite_if_empty,
        )
        from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
        from agent.app.knowledge.governance import ClinicalApprovalWorkflowService
        from agent.app.knowledge.retrieval import ApprovedKnowledgeRepository

        if (
            active_auth.allows_dev_session_endpoint()
            and not os.environ.get("MOTHER_AGENT_DB_PATH", "").strip()
        ):
            active_orchestrator = AgentOrchestrator(
                data_store=build_dev_synthetic_clinic_store(),
                ml_services=ml_services,
            )
        else:
            active_orchestrator = AgentOrchestrator(
                ml_services=ml_services,
            )
            if (
                active_auth.allows_dev_session_endpoint()
                and isinstance(active_orchestrator.data_adapter, SqliteApplicationDataAdapter)
            ):
                seed_dev_clinic_sqlite_if_empty(active_orchestrator.data_adapter)

        repo = (
            active_orchestrator.knowledge_retriever
            if isinstance(
                active_orchestrator.knowledge_retriever, ApprovedKnowledgeRepository
            )
            else None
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
    except ImportError:
        pass

    return app


app = create_app()
