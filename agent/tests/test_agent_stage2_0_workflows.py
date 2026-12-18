"""Conversational AI 2.0 Sub-stages D & E: Mother & ASHA Agent Workflow Tests."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from agent.app.core.orchestrator import AgentOrchestrator, build_default_tool_registry
from agent.app.data.dev_seed import build_dev_synthetic_clinic_store, seed_dev_clinic_sqlite_if_empty
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


class _WorkflowMockLLM(LLMProvider):
    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="mock_workflow_llm",
            is_configured=True,
            supports_offline=False,
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict:
        msg = request.user_message.lower()
        if "slots" in msg or "next week" in msg:
            return {
                "intent": "appointment_scheduling",
                "detected_language": "en",
                "proposed_tools": [
                    {"tool_name": "check_appointment_availability", "arguments": {"days_ahead": 7}}
                ],
            }
        if "book slot" in msg:
            return {
                "intent": "appointment_scheduling",
                "detected_language": "en",
                "proposed_tools": [
                    {
                        "tool_name": "schedule_appointment",
                        "arguments": {"date": "2026-12-26", "appointment_time": "11:00 AM"},
                    }
                ],
            }
        if "reschedule" in msg:
            return {
                "intent": "appointment_scheduling",
                "detected_language": "en",
                "proposed_tools": [
                    {
                        "tool_name": "reschedule_appointment",
                        "arguments": {
                            "appointment_code": "APT-DEV-001",
                            "new_date": "2026-12-29",
                            "new_time": "02:30 PM",
                            "reason": "Family travel",
                        },
                    }
                ],
            }
        if "cancel appointment" in msg:
            pid = "P031" if "p031" in msg else "P001"
            return {
                "intent": "appointment_scheduling",
                "detected_language": "en",
                "proposed_tools": [
                    {
                        "tool_name": "cancel_appointment",
                        "arguments": {
                            "patient_id": pid,
                            "appointment_code": "APT-DEV-001",
                            "reason": "Attending PHC directly",
                        },
                    }
                ],
            }
        if "daily task" in msg or "follow-up this week" in msg:
            return {
                "intent": "patient_record_enquiry",
                "detected_language": "en",
                "proposed_tools": [
                    {"tool_name": "generate_daily_task_summary", "arguments": {"include_routine": False}}
                ],
            }
        if "update note" in msg:
            return {
                "intent": "patient_record_enquiry",
                "detected_language": "en",
                "proposed_tools": [
                    {
                        "tool_name": "update_patient_record_notes",
                        "arguments": {
                            "patient_id": "P001",
                            "next_visit": "2026-12-30",
                            "care_status": "follow-up",
                            "coordination_note": "Iron tablet refill verified",
                        },
                    }
                ],
            }
        return {"intent": "general_conversation", "detected_language": "en", "response_text": "Okay."}

    def generate_response(self, request: LLMGenerationRequest) -> str:
        return "Completed grounded workflow update."


class TestStage20MotherAndAshaWorkflows(unittest.TestCase):
    """Validates Sub-stages D & E scheduling, daily tasks, record updates, and strict RBAC."""

    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(prefix="mother_s20_wf_")
        self.db_path = Path(self.tmpdir.name) / "wf.db"
        self.adapter = SqliteApplicationDataAdapter(self.db_path)
        seed_dev_clinic_sqlite_if_empty(self.adapter)

        self.mother_p001 = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001"),
            portal="MOTHER",
        )
        self.mother_p031 = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P031"),
            portal="MOTHER",
        )
        self.asha_001 = TrustedActorIdentity(
            actor=AccessActorContext(
                role="ASHA_WORKER",
                actor_id="ASHA001",
                assigned_patient_ids=("P001", "P002"),
            ),
            portal="ASHA_PORTAL",
        )
        self.orch = AgentOrchestrator(
            llm_provider=_WorkflowMockLLM(),
            data_adapter=self.adapter,
        )

    def tearDown(self) -> None:
        self.adapter.close()
        self.tmpdir.cleanup()

    def test_01_baseline_13_tool_registry_remains_intact_while_orchestrator_has_v2_tools(self) -> None:
        self.assertEqual(len(build_default_tool_registry().list_tools()), 13)
        self.assertEqual(len(self.orch.tool_registry.list_tools()), 21)

    def test_02_mother_slot_lookup_schedule_reschedule_cancel_and_rbac_isolation(self) -> None:
        conv = "conv-d-mother-1"
        slots = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Please schedule my next checkup next week",
        )
        self.assertEqual(slots.status, "completed")
        self.assertEqual(slots.actions[0].tool_name, "check_appointment_availability")
        self.assertGreater(slots.actions[0].result["slot_count"], 0)
        self.assertEqual(slots.actions[0].lifecycle_state, "completed")

        # Booking asks explicit confirmation first
        pending_book = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Book slot 2026-12-26 at 11:00 AM",
        )
        self.assertEqual(pending_book.status, "awaiting_confirmation")
        self.assertEqual(pending_book.actions[0].lifecycle_state, "awaiting_confirmation")
        tok_book = pending_book.confirmation_token
        assert tok_book is not None

        booked = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Confirm",
            confirmation_token=tok_book,
        )
        self.assertEqual(booked.status, "completed")
        apt_code = booked.actions[0].result["appointment_code"]
        self.assertEqual(booked.actions[0].result["date"], "2026-12-26")

        # Duplicate booking at same date+time must fail safely after confirmation
        dup_pending = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Book slot 2026-12-26 at 11:00 AM",
        )
        dup_exec = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Confirm",
            confirmation_token=dup_pending.confirmation_token,
        )
        self.assertEqual(dup_exec.status, "error")
        self.assertEqual(dup_exec.actions[0].lifecycle_state, "failed")

        # Reschedule APT-DEV-001
        resch_pending = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Reschedule APT-DEV-001",
        )
        resch_done = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Confirm",
            confirmation_token=resch_pending.confirmation_token,
        )
        self.assertEqual(resch_done.status, "completed")
        self.assertEqual(resch_done.actions[0].result["date"], "2026-12-29")

        # Another mother (P031) CANNOT cancel P001's appointment APT-DEV-001
        cross_mother = self.orch.handle_turn(
            identity=self.mother_p031,
            conversation_id="conv-d-mother-2",
            user_message="Cancel appointment APT-DEV-001 for P001",
        )
        self.assertEqual(cross_mother.status, "denied")

        # P001 CAN cancel her own APT-DEV-001 after confirmation
        cancel_pending = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Cancel appointment APT-DEV-001",
        )
        cancel_done = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id=conv,
            user_message="Confirm",
            confirmation_token=cancel_pending.confirmation_token,
        )
        self.assertEqual(cancel_done.status, "completed")
        self.assertEqual(cancel_done.actions[0].result["status"], "cancelled")
        self.assertIsNotNone(apt_code)

    def test_03_asha_daily_task_summary_and_patient_note_update_with_rbac(self) -> None:
        conv_a = "conv-e-asha-1"
        tasks = self.orch.handle_turn(
            identity=self.asha_001,
            conversation_id=conv_a,
            user_message="Generate daily task summary",
        )
        self.assertEqual(tasks.status, "completed")
        self.assertEqual(tasks.actions[0].tool_name, "generate_daily_task_summary")
        self.assertEqual(tasks.actions[0].result["assigned_cohort_count"], 2)
        self.assertGreaterEqual(tasks.actions[0].result["priority_followup_count"], 1)

        # Mother blocked cleanly from ASHA daily task tool & patient update tool
        mother_blocked = self.orch.handle_turn(
            identity=self.mother_p001,
            conversation_id="conv-e-mother-blocked",
            user_message="Generate daily task summary",
        )
        self.assertEqual(mother_blocked.status, "denied")

        # ASHA updates P001 next visit & care status via explicit confirmation
        upd_pending = self.orch.handle_turn(
            identity=self.asha_001,
            conversation_id=conv_a,
            user_message="Update note for P001",
        )
        self.assertEqual(upd_pending.status, "awaiting_confirmation")
        upd_done = self.orch.handle_turn(
            identity=self.asha_001,
            conversation_id=conv_a,
            user_message="Confirm",
            confirmation_token=upd_pending.confirmation_token,
        )
        self.assertEqual(upd_done.status, "completed")
        self.assertEqual(upd_done.actions[0].result["next_visit"], "2026-12-30")
        self.assertEqual(upd_done.actions[0].result["care_status"], "follow-up")

        # Also test InMemory store directly for parity
        mem_orch = AgentOrchestrator(
            llm_provider=_WorkflowMockLLM(),
            data_store=build_dev_synthetic_clinic_store(),
        )
        mem_res = mem_orch.handle_turn(
            identity=self.asha_001,
            conversation_id="conv-e-mem",
            user_message="Generate daily task summary",
        )
        self.assertEqual(mem_res.status, "completed")
        self.assertGreaterEqual(mem_res.actions[0].result["assigned_cohort_count"], 2)


if __name__ == "__main__":
    unittest.main()
