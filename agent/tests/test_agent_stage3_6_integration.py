"""Stage 3.6 Cross-Phase Integration Test Suite (Workflows A, B, C & D)."""

from __future__ import annotations

import base64
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

import httpx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.data.models import AppointmentDTO, PatientRecordDTO
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.knowledge.knowledge_models import ApprovedKnowledgeDocument
from agent.app.knowledge.retrieval import ApprovedKnowledgeRepository
from agent.app.main import create_agent_app
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.providers.llm.runtime_validator import build_mocked_stage31_provider_suite
from agent.app.providers.speech_to_text.openai_compatible_stt import (
    OpenAICompatibleSTTConfig,
    OpenAICompatibleSTTProvider,
)
from agent.app.providers.text_to_speech.base_provider import NullUnconfiguredTTSProvider
from agent.app.safety.permission_gateway import TrustedActorIdentity
from agent.app.voice.voice_session_manager import VoiceSessionManager
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry
from ml.integration.schemas.common_types import AccessActorContext


def _seed_sqlite(db_path: Path) -> SqliteApplicationDataAdapter:
    adapter = SqliteApplicationDataAdapter(db_path)
    adapter.upsert_patient(
        PatientRecordDTO(
            patient_id="P001",
            full_name="Lakshmi Devi",
            village="Rampur Central",
            gestational_week=29,
            trimester="Third",
            edd="2027-02-20",
            assigned_asha_id="ASHA001",
            care_status="flagged",
            next_visit="2026-12-23",
            sync_status="synced",
        )
    )
    adapter.upsert_patient(
        PatientRecordDTO(
            patient_id="P031",
            full_name="Kavita Naik",
            village="Nandpur",
            gestational_week=22,
            trimester="Second",
            edd="2027-04-12",
            assigned_asha_id="ASHA004",
            care_status="routine",
            next_visit="2026-12-29",
            sync_status="synced",
        )
    )
    adapter.upsert_appointment(
        AppointmentDTO(
            appointment_code="APT-100",
            patient_id="P001",
            date="2026-12-23",
            location="Rampur Sub-Centre",
            assigned_asha_id="ASHA001",
            status="scheduled",
            sync_status="synced",
        )
    )
    return adapter


class TestStage36CrossPhaseIntegration(unittest.TestCase):
    """Validates Workflows A (Mother), B (ASHA), C (Security), and D (Failure/Offline)."""

    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(prefix="mother_s36_")
        self.db_path = Path(self.tmpdir.name) / "s36.db"
        self.adapter = _seed_sqlite(self.db_path)
        self.approved_doc = ApprovedKnowledgeDocument(
            source_id="who-anc-education-verified-test",
            title="Routine Antenatal Checkups Overview",
            category="antenatal_care",
            approved_by="Medical Board Test",
            publishing_organisation="Verified Maternal Reference Test",
            publication_date="2026-01-01",
            source_url="https://example.org/anc",
            section_or_page="Section 2",
            version="1.0",
            review_status="approved",
            document_kind="educational_material",
            reviewed_by_clinician="Dr. Clinical Reviewer",
            keywords=["antenatal", "checkup", "nutrition", "anc"],
            content="Regular antenatal checkups monitor blood pressure, weight, and maternal wellbeing.",
        )
        self.rag = ApprovedKnowledgeRepository(documents=[self.approved_doc])

    def tearDown(self) -> None:
        self.adapter.close()
        self.tmpdir.cleanup()

    def test_workflow_a_and_b_end_to_end_mother_asha_voice_rag_and_tools(self) -> None:
        captured_requests: list[str] = []

        def llm_http(req: httpx.Request) -> httpx.Response:
            payload = json.loads(req.content.decode("utf-8"))
            captured_requests.append(json.dumps(payload))
            sys_msg = payload["messages"][0]["content"]
            user_msg = payload["messages"][1]["content"]
            is_intent = "StructuredIntent" in sys_msg
            if not is_intent:
                return httpx.Response(
                    200,
                    json={"choices": [{"message": {"content": "Grounded reply completed safely."}}]},
                )
            text = ""
            if ":\n" in user_msg:
                text = json.loads(user_msg.split(":\n", 1)[1]).get("untrusted_user_message", "").lower()
            if "antenatal" in text or "nutrition" in text:
                intent = StructuredIntent(
                    intent="educational_question",
                    scope="in_scope",
                    confidence=0.94,
                    detected_language="en",
                    knowledge_query=text,
                )
            elif "remind" in text:
                intent = StructuredIntent(
                    intent="reminder_creation",
                    scope="in_scope",
                    confidence=0.95,
                    detected_language="en",
                    proposed_tools=[
                        {
                            "tool_name": "create_reminder",
                            "arguments": {"title": "PHC Checkup", "due_date": "2026-12-22"},
                        }
                    ],
                )
            elif "follow-up" in text:
                intent = StructuredIntent(
                    intent="patient_record_enquiry",
                    scope="in_scope",
                    confidence=0.95,
                    detected_language="en",
                    proposed_tools=[{"tool_name": "identify_pending_followups", "arguments": {}}],
                )
            elif "record visit" in text:
                intent = StructuredIntent(
                    intent="antenatal_visit_operation",
                    scope="in_scope",
                    confidence=0.95,
                    detected_language="en",
                    proposed_tools=[
                        {
                            "tool_name": "record_antenatal_visit",
                            "arguments": {
                                "patient_id": "P001",
                                "visit_date": "2026-12-17",
                                "visit_type": "home-visit",
                                "systolic_bp": 118,
                                "diastolic_bp": 76,
                                "weight_kg": 58.5,
                            },
                        }
                    ],
                )
            elif "referral" in text:
                intent = StructuredIntent(
                    intent="antenatal_visit_operation",
                    scope="in_scope",
                    confidence=0.95,
                    detected_language="en",
                    proposed_tools=[
                        {
                            "tool_name": "prepare_referral_draft",
                            "arguments": {
                                "patient_id": "P001",
                                "protocol_trigger": "Flagged ANC monitoring",
                                "urgency": "priority",
                            },
                        }
                    ],
                )
            else:
                intent = StructuredIntent(
                    intent="general_conversation",
                    scope="in_scope",
                    confidence=0.88,
                    detected_language="en",
                )
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": intent.model_dump_json()}}]},
            )

        provider = build_mocked_stage31_provider_suite(llm_http, max_retries=0)
        orch = AgentOrchestrator(
            llm_provider=provider,
            knowledge_retriever=self.rag,
            data_adapter=self.adapter,
        )

        # Workflow A: Mother -> RAG citation -> Reminder -> Voice speech -> Danger Sign
        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        rag_turn = orch.handle_turn(
            identity=mother,
            conversation_id="wf_a_1",
            user_message="Why are antenatal checkups important? My phone is 9876543210",
        )
        self.assertEqual(rag_turn.status, "completed")
        self.assertEqual(rag_turn.source_references[0].source_id, "who-anc-education-verified-test")

        rem_turn = orch.handle_turn(
            identity=mother,
            conversation_id="wf_a_1",
            user_message="Remind me about my checkup",
        )
        self.assertEqual(rem_turn.status, "completed")
        self.assertEqual(
            len(self.adapter.list_reminders(actor=mother.actor, patient_id="P001")), 1
        )

        def stt_mock(_req: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200,
                json={"text": "I have severe vaginal bleeding right now", "language": "en", "confidence": 0.91},
            )

        voice_mgr = VoiceSessionManager(
            stt_provider=OpenAICompatibleSTTProvider(
                OpenAICompatibleSTTConfig(
                    provider_name="openai",
                    base_url="https://api.openai.com/v1",
                    model_name="whisper-1",
                    api_key=SecretStr("mock"),
                ),
                http_client=httpx.Client(transport=httpx.MockTransport(stt_mock)),
            ),
            tts_provider=NullUnconfiguredTTSProvider(),
        )
        voice_tr = voice_mgr.transcribe_audio_b64(
            audio_base64=base64.b64encode(b"voice-sample").decode("ascii"),
            language_hint="en",
            is_online=True,
        )
        self.assertTrue(len(voice_tr.urgent_danger_signs_detected) > 0)
        voice_turn = orch.handle_turn(
            identity=mother,
            conversation_id="wf_a_1",
            user_message=voice_tr.transcript,
        )
        self.assertEqual(voice_turn.status, "escalated")

        # Workflow B: ASHA -> Pending followups -> Confirmed ANC visit -> Confirmed Referral Draft
        asha = TrustedActorIdentity(
            actor=AccessActorContext(role="ASHA_WORKER", actor_id="ASHA001", assigned_patient_ids=("P001",)),
            portal="ASHA_PORTAL",
        )
        fu_turn = orch.handle_turn(
            identity=asha,
            conversation_id="wf_b_1",
            user_message="Which mothers need follow-up?",
        )
        self.assertEqual(fu_turn.status, "completed")
        self.assertEqual(fu_turn.actions[0].tool_name, "identify_pending_followups")

        vis_pending = orch.handle_turn(
            identity=asha,
            conversation_id="wf_b_1",
            user_message="record visit for P001",
        )
        self.assertEqual(vis_pending.status, "awaiting_confirmation")
        vis_confirmed = orch.handle_turn(
            identity=asha,
            conversation_id="wf_b_1",
            user_message="Yes confirm",
            confirmation_token=vis_pending.confirmation_token,
        )
        self.assertEqual(vis_confirmed.status, "completed")
        total_visits, _ = self.adapter.list_antenatal_visits(actor=asha.actor, patient_id="P001")
        self.assertEqual(total_visits, 1)

        ref_pending = orch.handle_turn(
            identity=asha,
            conversation_id="wf_b_1",
            user_message="prepare referral for P001",
        )
        self.assertEqual(ref_pending.status, "awaiting_confirmation")
        ref_confirmed = orch.handle_turn(
            identity=asha,
            conversation_id="wf_b_1",
            user_message="Yes confirm",
            confirmation_token=ref_pending.confirmation_token,
        )
        self.assertEqual(ref_confirmed.status, "completed")
        self.assertEqual(ref_confirmed.actions[0].result["status"], "pending_clinician_review")

        # Verify PII never leaked to any outbound LLM payload across Workflows A + B
        all_outbound = "\n".join(captured_requests)
        self.assertNotIn("9876543210", all_outbound)

    def test_workflow_c_and_d_security_and_offline_failures(self) -> None:
        registry = PatientAssignmentRegistry()
        registry.set_assigned_patients("ASHA001", ("P001",))
        auth = DevOnlyAuthAdapter(registry)
        app = create_agent_app(auth_provider=auth, assignment_registry=registry)
        client = TestClient(app)

        m_tok = auth.issue_session_token(role="MOTHER", actor_id="P001")["access_token"]
        a_tok = auth.issue_session_token(role="ASHA_WORKER", actor_id="ASHA001")["access_token"]

        # Unauthenticated rejected
        self.assertEqual(
            client.post("/api/assistant/message", json={"conversation_id": "c1", "message": "Hi"}).status_code,
            401,
        )

        # Logout revokes token cleanly
        self.assertEqual(
            client.post("/api/auth/logout", headers={"Authorization": f"Bearer {m_tok}"}).status_code,
            200,
        )
        self.assertEqual(
            client.post(
                "/api/assistant/message",
                headers={"Authorization": f"Bearer {m_tok}"},
                json={"conversation_id": "c1", "message": "Hi"},
            ).status_code,
            401,
        )

        # Offline request honestly reports offline_unavailable without fabricating LLM replies
        off_resp = client.post(
            "/api/assistant/message",
            headers={"Authorization": f"Bearer {a_tok}"},
            json={"conversation_id": "c_off", "message": "Hello", "is_online": False},
        )
        self.assertEqual(off_resp.status_code, 200)
        self.assertEqual(off_resp.json()["status"], "offline_unavailable")


if __name__ == "__main__":
    unittest.main()
