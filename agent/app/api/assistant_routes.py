"""FastAPI endpoints defining Stage 1 Assistant API contracts.

Reuses `ml.api.auth.DevOnlyAuthAdapter` and `PatientAssignmentRegistry` for bearer
authentication; never trusts raw roles supplied inside JSON request bodies.
"""

from __future__ import annotations

import json
from dataclasses import replace as dataclass_replace
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from agent.app.auth.auth_factory import create_auth_provider_from_env
from agent.app.auth.base_auth import AuthProvider, AuthenticatedSessionContext
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.data.models import (
    OfflinePatientSyncItem,
    OfflineReminderSyncItem,
    OfflineVisitSyncItem,
)
from agent.app.providers.llm.provider_factory import describe_recommended_provider
from agent.app.providers.text_to_speech.provider_factory import resolve_tts_provider_name
from agent.app.safety.permission_gateway import TrustedActorIdentity
from agent.app.voice.voice_session_manager import VoiceSessionManager
from ml.api.auth import (
    PatientAssignmentRegistry,
    make_current_session_dependency,
)


class AssistantMessageApiRequest(BaseModel):
    """Strict API request envelope (never accepts authoritative role or assignment overrides)."""

    model_config = ConfigDict(extra="forbid")

    conversation_id: str = Field(..., min_length=1, max_length=100)
    message: str = Field(..., min_length=1, max_length=2000)
    preferred_language: str | None = Field(default=None, max_length=16)
    confirmation_token: str | None = Field(default=None, max_length=80)
    is_online: bool = True
    reported_danger_signs: list[str] = Field(default_factory=list, max_length=20)


class AssistantSyncApiRequest(BaseModel):
    """Explicit authenticated offline-sync batch submitted by frontend Dexie bridge."""

    model_config = ConfigDict(extra="forbid")

    visits: list[OfflineVisitSyncItem] = Field(default_factory=list, max_length=50)
    reminders: list[OfflineReminderSyncItem] = Field(default_factory=list, max_length=50)
    patients: list[OfflinePatientSyncItem] = Field(default_factory=list, max_length=100)


class VoiceTranscribeApiRequest(BaseModel):
    """Bounded ephemeral audio transcription request (Stage 3.5)."""

    model_config = ConfigDict(extra="forbid")

    audio_base64: str = Field(..., min_length=4, max_length=8_000_000)
    language_hint: str | None = Field(default="en", max_length=16)
    mime_type: str = Field(default="audio/webm", min_length=5, max_length=64)
    is_online: bool = True


class VoiceSynthesizeApiRequest(BaseModel):
    """Spoken assistant response synthesis request (Stage 3.5 & Native Voice 2.0)."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(..., min_length=1, max_length=2000)
    language_code: str = Field(default="en", min_length=2, max_length=16)
    voice_id: str | None = Field(default=None, max_length=80)
    is_online: bool = True


def build_assistant_router(
    *,
    orchestrator: AgentOrchestrator | None = None,
    assignment_registry: PatientAssignmentRegistry | None = None,
    auth_provider: AuthProvider | None = None,
) -> APIRouter:
    """Create FastAPI router exposing /api/assistant/* endpoints cleanly."""
    engine = orchestrator or AgentOrchestrator()
    registry = assignment_registry or PatientAssignmentRegistry()
    active_auth = auth_provider or create_auth_provider_from_env(
        assignment_registry=registry
    )
    voice_manager = VoiceSessionManager(
        stt_provider=engine.language_router.stt_provider,
        tts_provider=engine.language_router.tts_provider,
        danger_sign_router=engine.danger_sign_router,
    )
    get_current_session = make_current_session_dependency(active_auth)

    router = APIRouter(prefix="/api/assistant", tags=["MOTHER Assistant Stage 3"])

    @router.get("/health")
    def get_assistant_health() -> dict[str, Any]:
        caps = engine.llm_provider.capabilities()
        auth_caps = active_auth.capabilities()
        stt_en = engine.language_router.stt_provider.get_language_support("en").stt_supported
        tts_en = engine.language_router.tts_provider.get_language_support("en").tts_supported
        return {
            "status": "ready" if caps.is_configured else "provider_not_configured",
            "stage": "stage_3_5_multilingual_rag_voice",
            "llm_provider": caps.provider_name,
            "llm_model": caps.model_name,
            "llm_configured": caps.is_configured,
            "offline_llm_supported": caps.supports_offline,
            "stt_configured": stt_en,
            "tts_configured": tts_en,
            "auth_mode": auth_caps.provider_name,
            "auth_is_production": auth_caps.is_production_provider,
            "persistence_adapter": engine.data_adapter.adapter_kind,
            "recommended_provider": describe_recommended_provider(),
        }

    @router.get("/languages")
    def get_supported_languages() -> dict[str, Any]:
        langs = []
        for info in engine.language_router.list_supported_languages():
            stt = engine.language_router.stt_provider.get_language_support(info.code)
            tts = engine.language_router.tts_provider.get_language_support(info.code)
            langs.append(
                {
                    "code": info.code,
                    "english_name": info.english_name,
                    "native_name": info.native_name,
                    "text_supported": info.text_supported,
                    "mixed_language_supported": info.mixed_language_supported,
                    "stt_supported": stt.stt_supported,
                    "tts_supported": tts.tts_supported,
                    "speech_notes": info.speech_notes,
                }
            )
        return {"languages": langs}

    @router.get("/capabilities")
    def get_assistant_capabilities(
        session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        actor = session_ctx.actor
        return {
            "actor_id": actor.actor_id,
            "derived_role": actor.role,
            "session_id": session_ctx.session_id,
            "supervisor_explicitly_authorized": session_ctx.supervisor_explicitly_authorized,
            "available_tools": engine.tool_registry.list_specs_for_role(actor.role),
            "autonomy_classes": [
                "READ",
                "LOW_RISK_WRITE",
                "SENSITIVE_WRITE",
                "EXTERNAL_ACTION",
                "PROHIBITED",
            ],
        }

    @router.post("/message")
    def post_assistant_message(
        body: AssistantMessageApiRequest,
        session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        actor = session_ctx.actor
        portal = "MOTHER" if actor.role == "MOTHER" else "ASHA_PORTAL"
        identity = TrustedActorIdentity(
            actor=actor,
            portal=portal,
            supervisor_explicitly_authorized=session_ctx.supervisor_explicitly_authorized,
        )
        response = engine.handle_turn(
            identity=identity,
            conversation_id=body.conversation_id,
            user_message=body.message,
            preferred_language=body.preferred_language,
            confirmation_token=body.confirmation_token,
            is_online=body.is_online,
            reported_danger_signs=body.reported_danger_signs,
        )
        return response.model_dump()

    @router.post("/message/stream")
    def post_assistant_message_stream(
        body: AssistantMessageApiRequest,
        session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> StreamingResponse:
        actor = session_ctx.actor
        portal = "MOTHER" if actor.role == "MOTHER" else "ASHA_PORTAL"
        identity = TrustedActorIdentity(
            actor=actor,
            portal=portal,
            supervisor_explicitly_authorized=session_ctx.supervisor_explicitly_authorized,
        )

        def _event_generator():
            try:
                for evt in engine.handle_turn_stream(
                    identity=identity,
                    conversation_id=body.conversation_id,
                    user_message=body.message,
                    preferred_language=body.preferred_language,
                    confirmation_token=body.confirmation_token,
                    is_online=body.is_online,
                    reported_danger_signs=body.reported_danger_signs,
                ):
                    evt_name = str(evt.get("event") or "message")
                    payload_json = json.dumps(evt, ensure_ascii=False)
                    yield f"event: {evt_name}\ndata: {payload_json}\n\n"
            except Exception:
                err_payload = json.dumps(
                    {
                        "event": "error",
                        "detail": "The assistant stream encountered an unexpected interruption.",
                    }
                )
                yield f"event: error\ndata: {err_payload}\n\n"

        return StreamingResponse(
            _event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    @router.post("/sync")
    def post_assistant_sync(
        body: AssistantSyncApiRequest,
        session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        """Reconcile pending offline Dexie records via server-verified actor RBAC."""
        sync_actor = session_ctx.actor
        if body.patients:
            if (
                sync_actor.role in ("SUPERVISOR", "ADMIN")
                and session_ctx.supervisor_explicitly_authorized
            ):
                for pat in body.patients:
                    registry.assign_patient(pat.assigned_asha_id, pat.patient_id)
            elif sync_actor.role == "ASHA_WORKER":
                actor_upper = sync_actor.actor_id.strip().upper()
                for pat in body.patients:
                    clean_pid = pat.patient_id.strip().upper()
                    clean_asha = pat.assigned_asha_id.strip().upper()
                    owner = registry.get_owner_asha(clean_pid)
                    # Allow only unassigned/new local patient IDs belonging to this ASHA
                    if clean_asha == actor_upper and owner is None:
                        registry.assign_patient(actor_upper, clean_pid)
                sync_actor = dataclass_replace(
                    sync_actor,
                    assigned_patient_ids=registry.get_assigned_patients(actor_upper),
                )
        result = engine.data_adapter.sync_offline_records(
            actor=sync_actor,
            visits=body.visits,
            reminders=body.reminders,
            patients=body.patients,
            supervisor_explicitly_authorized=session_ctx.supervisor_explicitly_authorized,
        )
        return result.model_dump()

    @router.get("/voice/capabilities")
    def get_voice_capabilities() -> dict[str, Any]:
        tts_provider_name = resolve_tts_provider_name(engine.language_router.tts_provider)
        langs = []
        for info in engine.language_router.list_supported_languages():
            stt = engine.language_router.stt_provider.get_language_support(info.code)
            tts = engine.language_router.tts_provider.get_language_support(info.code)
            default_voice = tts.available_voices[0] if tts.available_voices else None
            langs.append(
                {
                    "code": info.code,
                    "english_name": info.english_name,
                    "stt_supported": stt.stt_supported,
                    "stt_note": stt.status_note,
                    "tts_supported": tts.tts_supported,
                    "tts_note": tts.status_note,
                    "available_voices": list(tts.available_voices),
                    "default_voice_id": default_voice,
                }
            )
        return {
            "backend_stt_configured": any(item["stt_supported"] for item in langs),
            "backend_tts_configured": any(item["tts_supported"] for item in langs),
            "tts_provider": tts_provider_name,
            "tts_streaming_supported": False,
            "offline_voice_supported": False,
            "languages": langs,
        }

    @router.post("/voice/transcribe")
    def post_voice_transcribe(
        body: VoiceTranscribeApiRequest,
        _session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        """Transcribe bounded ephemeral audio and surface clinical review flags."""
        res = voice_manager.transcribe_audio_b64(
            audio_base64=body.audio_base64,
            language_hint=body.language_hint,
            mime_type=body.mime_type,
            is_online=body.is_online,
        )
        return {
            "status": res.status,
            "transcript": res.transcript,
            "language_code": res.language_code,
            "confidence": res.confidence,
            "is_code_switched": res.is_code_switched,
            "requires_transcript_confirmation": res.requires_transcript_confirmation,
            "uncertainty_reason": res.uncertainty_reason,
            "urgent_danger_signs_detected": list(res.urgent_danger_signs_detected),
            "error_detail": res.error_detail,
        }

    @router.post("/voice/synthesize")
    def post_voice_synthesize(
        body: VoiceSynthesizeApiRequest,
        _session_ctx: AuthenticatedSessionContext = Depends(get_current_session),
    ) -> dict[str, Any]:
        """Synthesize spoken response audio via configured TTS provider."""
        res = voice_manager.synthesize_speech(
            text=body.text,
            language_code=body.language_code,
            voice_id=body.voice_id,
            is_online=body.is_online,
        )
        return {
            "status": res.status,
            "audio_base64": res.audio_base64,
            "mime_type": res.mime_type,
            "language_code": res.language_code,
            "voice_id": res.voice_id,
            "provider_name": res.provider_name,
            "cache_hit": res.cache_hit,
            "latency_ms": res.latency_ms,
            "error_detail": res.error_detail,
        }

    return router
