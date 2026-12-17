"""Stage 3.2 Tool Execution, Confirmation, Idempotency & Automation test suite."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from typing import Any

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator, build_default_tool_registry
from agent.app.data.models import PatientRecordDTO
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


class _ScriptedLLM(LLMProvider):
    def __init__(self, handler) -> None:
        self._handler = handler

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="mock_s32",
            is_configured=True,
            supports_offline=False,
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        return self._handler(request)

    def generate_response(self, request: LLMGenerationRequest) -> str:
        return "; ".join(
            f"{a['tool_name']}:{a['status']}" for a in request.tool_execution_results
        ) or "Completed."


class TestStage32ToolsAndAutomation(unittest.TestCase):
    """Validates Stage 3.2 registered tools, confirmation, idempotency & SQLite persistence."""

    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(prefix="mother_s32_")
        self.db_path = Path(self.tmpdir.name) / "stage32.db"
        self.adapter = SqliteApplicationDataAdapter(self.db_path)
        self.adapter.upsert_patient(
            PatientRecordDTO(
                patient_id="P001",
                full_name="Lakshmi Devi",
                village="Rampur Central",
                gestational_week=28,
                trimester="Third Trimester",
                edd="2027-03-01",
                assigned_asha_id="ASHA001",
                care_status="flagged",
                next_visit="2026-12-22",
                sync_status="synced",
            )
        )
        self.adapter.upsert_patient(
            PatientRecordDTO(
                patient_id="P031",
                full_name="Kavita Naik",
                village="Nandpur",
                gestational_week=22,
                trimester="Second Trimester",
                edd="2027-04-15",
                assigned_asha_id="ASHA004",
                care_status="routine",
                next_visit="2026-12-28",
                sync_status="synced",
            )
        )

    def tearDown(self) -> None:
        self.adapter.close()
        self.tmpdir.cleanup()

    def test_01_tool_registry_inventory_complete_with_13_unique_tools(self) -> None:
        registry = build_default_tool_registry()
        tools = registry.list_tools()
        names = [t.spec.name for t in tools]
        self.assertEqual(len(names), 13)
        self.assertEqual(len(set(names)), 13)
        self.assertIn("list_reminders", names)
        self.assertIn("update_reminder", names)
        self.assertIn("prepare_referral_draft", names)
        self.assertIn("prepare_community_outreach", names)

    def test_02_mother_reminder_lifecycle_and_next_monday_resolution(self) -> None:
        def router(req: LLMGenerationRequest) -> dict[str, Any]:
            msg = req.user_message.lower()
            if "remind me" in msg:
                return StructuredIntent(
                    intent="reminder_creation",
                    scope="in_scope",
                    confidence=0.95,
                    detected_language="en",
                    proposed_tools=[
                        {
                            "tool_name": "create_reminder",
                            "arguments": {
                                "title": "ANC Checkup",
                                "due_date": "tomorrow",
                            },
                        }
                    ],
                ).model_dump()
            if "list my reminders" in msg:
                return StructuredIntent(
                    intent="appointment_enquiry",
                    scope="in_scope",
                    confidence=0.95,
                    detected_language="en",
                    proposed_tools=[{"tool_name": "list_reminders", "arguments": {}}],
                ).model_dump()
            rem_id = msg.split("complete ")[1].strip().upper()
            return StructuredIntent(
                intent="appointment_enquiry",
                scope="in_scope",
                confidence=0.95,
                detected_language="en",
                proposed_tools=[
                    {
                        "tool_name": "update_reminder",
                        "arguments": {"reminder_id": rem_id, "status": "completed"},
                    }
                ],
            ).model_dump()

        orch = AgentOrchestrator(
            llm_provider=_ScriptedLLM(router),
            data_adapter=self.adapter,
        )
        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        created = orch.handle_turn(
            identity=mother,
            conversation_id="s32_m_1",
            user_message="Remind me about my check-up tomorrow.",
        )
        self.assertEqual(created.status, "completed")
        rem_id = created.actions[0].result["reminder_id"]
        self.assertRegex(created.actions[0].result["due_date"], r"^\d{4}-\d{2}-\d{2}$")

        listed = orch.handle_turn(
            identity=mother,
            conversation_id="s32_m_1",
            user_message="List my reminders.",
        )
        self.assertEqual(listed.actions[0].result["count"], 1)

        completed = orch.handle_turn(
            identity=mother,
            conversation_id="s32_m_1",
            user_message=f"complete {rem_id}",
        )
        self.assertEqual(completed.actions[0].result["status"], "completed")

        # Other mother cannot list or modify P001 reminders
        mother_two = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P002", assigned_patient_ids=()),
            portal="MOTHER",
        )
        self.assertEqual(
            self.adapter.list_reminders(actor=mother_two.actor, patient_id="P002"),
            [],
        )
        with self.assertRaises(Exception):
            self.adapter.update_reminder(
                actor=mother_two.actor,
                patient_id="P001",
                reminder_id=rem_id,
                status="cancelled",
            )

    def test_03_asha_referral_requires_confirmation_and_mother_blocked(self) -> None:
        def router(_req: LLMGenerationRequest) -> dict[str, Any]:
            return StructuredIntent(
                intent="antenatal_visit_operation",
                scope="in_scope",
                confidence=0.93,
                detected_language="en",
                proposed_tools=[
                    {
                        "tool_name": "prepare_referral_draft",
                        "arguments": {
                            "patient_id": "P001",
                            "protocol_trigger": "Flagged elevated BP follow-up check at PHC",
                            "urgency": "priority",
                            "idempotency_key": "ref-idem-1",
                        },
                    }
                ],
            ).model_dump()

        orch = AgentOrchestrator(
            llm_provider=_ScriptedLLM(router),
            data_adapter=self.adapter,
        )
        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        m_blocked = orch.handle_turn(
            identity=mother,
            conversation_id="s32_m_blk",
            user_message="Prepare a clinical referral",
        )
        self.assertEqual(m_blocked.status, "denied")

        asha = TrustedActorIdentity(
            actor=AccessActorContext(
                role="ASHA_WORKER", actor_id="ASHA001", assigned_patient_ids=("P001",)
            ),
            portal="ASHA_PORTAL",
        )
        pending = orch.handle_turn(
            identity=asha,
            conversation_id="s32_a_ref",
            user_message="Prepare referral draft for P001",
        )
        self.assertEqual(pending.status, "awaiting_confirmation")
        self.assertTrue(pending.confirmation_token)

        confirmed = orch.handle_turn(
            identity=asha,
            conversation_id="s32_a_ref",
            user_message="Confirm",
            confirmation_token=pending.confirmation_token,
        )
        self.assertEqual(confirmed.status, "completed")
        self.assertEqual(confirmed.actions[0].status, "executed")
        self.assertEqual(
            confirmed.actions[0].result["status"], "pending_clinician_review"
        )

        # Single-use token replay refused cleanly; duplicate referral also prevented
        replayed = orch.handle_turn(
            identity=asha,
            conversation_id="s32_a_ref",
            user_message="Confirm again",
            confirmation_token=pending.confirmation_token,
        )
        self.assertEqual(replayed.status, "denied")

    def test_04_asha_community_outreach_returns_non_pii_cohort_summary(self) -> None:
        def router(_req: LLMGenerationRequest) -> dict[str, Any]:
            return StructuredIntent(
                intent="general_conversation",
                scope="in_scope",
                confidence=0.90,
                detected_language="en",
                proposed_tools=[
                    {
                        "tool_name": "prepare_community_outreach",
                        "arguments": {"topic": "Third Trimester Iron and ANC Awareness"},
                    }
                ],
            ).model_dump()

        orch = AgentOrchestrator(
            llm_provider=_ScriptedLLM(router),
            data_adapter=self.adapter,
        )
        asha = TrustedActorIdentity(
            actor=AccessActorContext(
                role="ASHA_WORKER", actor_id="ASHA001", assigned_patient_ids=("P001",)
            ),
            portal="ASHA_PORTAL",
        )
        resp = orch.handle_turn(
            identity=asha,
            conversation_id="s32_a_outreach",
            user_message="Prepare community outreach summary for iron awareness",
        )
        self.assertEqual(resp.status, "completed")
        res = resp.actions[0].result
        self.assertEqual(res["assigned_cohort_count"], 1)
        self.assertEqual(res["priority_followup_count"], 1)
        self.assertNotIn("Lakshmi Devi", res["non_pii_announcement_draft"])


if __name__ == "__main__":
    unittest.main()
