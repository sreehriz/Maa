"""Stages 6 & 7 tests: ASHA monitoring Q&A, workflow documentation, and Mother/ASHA task automation."""

from __future__ import annotations

import unittest

from agent.app.core.intent_models import ProposedToolCall, StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.data.dev_seed import build_dev_synthetic_clinic_store
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


class _ScriptedStage67Provider(LLMProvider):
    """Deterministic stub testing Stage 6 educational retrieval & Stage 7 multi-step tool workflows."""

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="scripted_stage6_7",
            is_configured=True,
            supports_offline=True,
            supported_text_languages=("en", "kn", "ml", "hi", "tcy"),
            supports_mixed_language=False,
            model_name="scripted-stage6-7",
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> StructuredIntent:
        text = request.user_message.lower()
        if "how do i log a home visit in mother" in text:
            return StructuredIntent(
                intent="educational_question",
                scope="in_scope",
                confidence=0.95,
                detected_language="en",
                knowledge_query="log home-visit workflow form observations",
            )
        if "monitor in a mother with high blood pressure" in text:
            return StructuredIntent(
                intent="educational_question",
                scope="in_scope",
                confidence=0.94,
                detected_language="en",
                response_text=(
                    "Monitor blood pressure trend, ask about severe headache, blurred vision, "
                    "sudden facial/hand swelling, upper abdominal pain, or reduced fetal movements, "
                    "and refer promptly to the ANM or PHC Medical Officer for clinical evaluation."
                ),
            )
        if "check available slots" in text or "schedule my next checkup" in text:
            return StructuredIntent(
                intent="appointment_scheduling",
                scope="in_scope",
                confidence=0.94,
                detected_language="en",
                proposed_tools=[
                    ProposedToolCall(
                        tool_name="check_appointment_availability",
                        arguments={"preferred_date": "2026-12-26"},
                        reasoning_summary="Inspect clinic appointment availability",
                    )
                ],
            )
        if "book appointment" in text:
            return StructuredIntent(
                intent="appointment_scheduling",
                scope="in_scope",
                confidence=0.94,
                detected_language="en",
                proposed_tools=[
                    ProposedToolCall(
                        tool_name="schedule_appointment",
                        arguments={
                            "patient_id": "P001",
                            "date": "2026-12-29",
                            "location": "Rampur Sub-Centre",
                            "notes": "Routine third-trimester ANC follow-up",
                        },
                        reasoning_summary="Schedule verified appointment (requires confirmation)",
                    )
                ],
            )
        if "connect me with my asha" in text:
            return StructuredIntent(
                intent="asha_connection_request",
                scope="in_scope",
                confidence=0.93,
                detected_language="en",
                proposed_tools=[
                    ProposedToolCall(
                        tool_name="request_asha_connection",
                        arguments={"topic": "Question about iron supplements", "urgency": "routine"},
                        reasoning_summary="Connect mother with assigned ASHA worker",
                    )
                ],
            )
        if "record today's visit" in text or "log home visit for p001" in text:
            return StructuredIntent(
                intent="antenatal_visit_operation",
                scope="in_scope",
                confidence=0.95,
                detected_language="en",
                proposed_tools=[
                    ProposedToolCall(
                        tool_name="record_antenatal_visit",
                        arguments={
                            "patient_id": "P001",
                            "visit_date": "2026-12-18",
                            "visit_type": "home-visit",
                            "systolic_bp": 120,
                            "diastolic_bp": 78,
                            "weight_kg": 59.5,
                            "observations": "Routine follow-up check completed cleanly.",
                        },
                        reasoning_summary="Record antenatal home visit (sensitive write)",
                    )
                ],
            )
        if "daily task summary" in text:
            return StructuredIntent(
                intent="patient_record_enquiry",
                scope="in_scope",
                confidence=0.95,
                detected_language="en",
                proposed_tools=[
                    ProposedToolCall(
                        tool_name="generate_daily_task_summary",
                        arguments={"include_routine": False},
                        reasoning_summary="Summarize ASHA overdue visits and pending tasks",
                    )
                ],
            )
        return StructuredIntent(
            intent="general_conversation",
            scope="in_scope",
            confidence=0.8,
            detected_language="en",
            response_text="Ready to assist.",
        )

    def generate_response(self, request: LLMGenerationRequest) -> str:
        retrieved = list(request.retrieved_knowledge or ())
        results = list(request.tool_execution_results or ())
        if retrieved:
            return str(retrieved[0].get("content", ""))
        if results:
            first = results[0]
            if first.get("status") != "executed":
                return f"Action status={first.get('status')}: {first.get('summary')}"
            return f"Verified {first.get('tool_name')}: {first.get('summary')}"
        return "Completed."


def _mother_p001() -> TrustedActorIdentity:
    return TrustedActorIdentity(
        portal="MOTHER",
        actor=AccessActorContext(role="MOTHER", actor_id="P001"),
    )


def _asha_001() -> TrustedActorIdentity:
    return TrustedActorIdentity(
        portal="ASHA_PORTAL",
        actor=AccessActorContext(
            role="ASHA_WORKER",
            actor_id="ASHA001",
            assigned_patient_ids=tuple(f"P{i:03d}" for i in range(1, 11)),
        ),
    )


class Stage6And7Tests(unittest.TestCase):
    def test_stage6_asha_app_workflow_and_monitoring_guidance_without_false_escalation(self) -> None:
        orch = AgentOrchestrator(
            llm_provider=_ScriptedStage67Provider(),
            data_store=build_dev_synthetic_clinic_store(),
        )
        asha = _asha_001()

        # App workflow question hits approved_app_guide entry without pending warning
        rec_turn = orch.handle_turn(
            identity=asha,
            conversation_id="conv-s6-home-rec",
            user_message="How do I log a home visit in MOTHER?",
        )
        self.assertEqual(rec_turn.status, "completed")
        self.assertTrue(any(s.source_id == "mother-asha-home-visit-recording-v1" for s in rec_turn.source_references))
        self.assertIn("blood pressure", rec_turn.reply_text.lower())

        # Clinical high BP monitoring Q&A stays non-diagnostic educational (not blocked or false emergency)
        bp_turn = orch.handle_turn(
            identity=asha,
            conversation_id="conv-s6-bp-qa",
            user_message="What should I monitor in a mother with high blood pressure?",
        )
        self.assertEqual(bp_turn.status, "completed")
        self.assertFalse(bp_turn.safety_flags.danger_sign_escalated)
        self.assertIn("severe headache", bp_turn.reply_text.lower())

    def test_stage7_mother_slot_check_confirmed_booking_and_asha_connect(self) -> None:
        store = build_dev_synthetic_clinic_store()
        orch = AgentOrchestrator(
            llm_provider=_ScriptedStage67Provider(),
            data_store=store,
        )
        mother = _mother_p001()

        # Check appointment availability directly
        slots = orch.handle_turn(
            identity=mother,
            conversation_id="conv-s7-m1",
            user_message="Check available slots for my next checkup",
        )
        self.assertEqual(slots.status, "completed")
        self.assertEqual(slots.actions[0].tool_name, "check_appointment_availability")
        self.assertTrue((slots.actions[0].result or {}).get("available_slots"))

        # Book appointment requires confirmation token, then persists after confirm
        pending = orch.handle_turn(
            identity=mother,
            conversation_id="conv-s7-m1",
            user_message="Book appointment for 2026-12-29",
        )
        self.assertEqual(pending.status, "awaiting_confirmation")
        self.assertTrue(pending.confirmation_token)

        confirmed = orch.handle_turn(
            identity=mother,
            conversation_id="conv-s7-m1",
            user_message="Yes, confirm booking",
            confirmation_token=pending.confirmation_token or "",
        )
        self.assertEqual(confirmed.status, "completed")
        self.assertEqual(confirmed.actions[0].tool_name, "schedule_appointment")
        self.assertTrue(any(a.get("date") == "2026-12-29" for a in store.appointments))

        # External action: connect with ASHA also requires confirmation & persists
        conn_pending = orch.handle_turn(
            identity=mother,
            conversation_id="conv-s7-m1",
            user_message="Connect me with my ASHA worker",
        )
        self.assertEqual(conn_pending.status, "awaiting_confirmation")
        conn_ok = orch.handle_turn(
            identity=mother,
            conversation_id="conv-s7-m1",
            user_message="Yes, confirm connection request",
            confirmation_token=conn_pending.confirmation_token or "",
        )
        self.assertEqual(conn_ok.status, "completed")
        self.assertEqual(conn_ok.actions[0].tool_name, "request_asha_connection")

    def test_stage7_asha_daily_tasks_and_visit_recording_cross_check(self) -> None:
        store = build_dev_synthetic_clinic_store()
        orch = AgentOrchestrator(
            llm_provider=_ScriptedStage67Provider(),
            data_store=store,
        )
        asha = _asha_001()

        # Mother cannot invoke ASHA-only generate_daily_task_summary
        mother_denied = orch.handle_turn(
            identity=_mother_p001(),
            conversation_id="conv-s7-m-deny",
            user_message="Generate daily task summary",
        )
        self.assertEqual(mother_denied.actions[0].status, "denied")

        # ASHA gets verified daily tasks
        tasks = orch.handle_turn(
            identity=asha,
            conversation_id="conv-s7-asha1",
            user_message="Generate daily task summary",
        )
        self.assertEqual(tasks.status, "completed")
        self.assertGreaterEqual((tasks.actions[0].result or {}).get("assigned_cohort_count", 0), 10)

        # ASHA records antenatal visit -> awaits confirmation -> verified saved in store
        vis_pending = orch.handle_turn(
            identity=asha,
            conversation_id="conv-s7-asha1",
            user_message="Log home visit for P001",
        )
        self.assertEqual(vis_pending.status, "awaiting_confirmation")
        vis_done = orch.handle_turn(
            identity=asha,
            conversation_id="conv-s7-asha1",
            user_message="Confirm visit save",
            confirmation_token=vis_pending.confirmation_token or "",
        )
        self.assertEqual(vis_done.status, "completed")
        self.assertTrue(
            any(v.get("visit_date") == "2026-12-18" and v.get("patient_id") == "P001" for v in store.visits)
        )


if __name__ == "__main__":
    unittest.main()
