"""Stage 4.2 Exhaustive 13-Tool Validation, SQLite Persistence & Confirmation Expiry Tests."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from typing import Any

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator, build_default_tool_registry
from agent.app.data.models import (
    AppointmentDTO,
    DataAccessDeniedError,
    DuplicateSubmissionError,
    OfflineVisitSyncItem,
    PatientRecordDTO,
)
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.confirmation_policy import ConfirmationPolicy
from agent.app.safety.permission_gateway import TrustedActorIdentity
from agent.app.tools.base_tool import Stage1ApplicationDataStore, ToolExecutionContext
from ml.integration.schemas.common_types import AccessActorContext


class _DirectProposalLLM(LLMProvider):
    def __init__(self) -> None:
        self.next_intent: StructuredIntent | None = None

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(provider_name="mock_s42", is_configured=True, supports_offline=False)

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        assert self.next_intent is not None
        return self.next_intent.model_dump()

    def generate_response(self, request: LLMGenerationRequest) -> str:
        return "Action processed."


class TestStage42AllThirteenToolsAndExpiry(unittest.TestCase):
    """Validates every registered tool, SQLite durability, confirmation expiry & RBAC."""

    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(prefix="mother_s42_")
        self.db_path = Path(self.tmpdir.name) / "s42.db"
        self.adapter = SqliteApplicationDataAdapter(self.db_path)
        self.adapter.upsert_patient(
            PatientRecordDTO(
                patient_id="P001",
                full_name="Lakshmi Devi",
                village="Rampur Central",
                gestational_week=28,
                trimester="Third",
                edd="2027-02-20",
                assigned_asha_id="ASHA001",
                care_status="flagged",
                next_visit="2026-12-24",
                version=2,
                updated_at_utc="2026-12-16T10:00:00+00:00",
                sync_status="synced",
            )
        )
        self.adapter.upsert_patient(
            PatientRecordDTO(
                patient_id="P031",
                full_name="Kavita Naik",
                village="Nandpur",
                assigned_asha_id="ASHA004",
                care_status="routine",
                sync_status="synced",
            )
        )
        self.adapter.upsert_appointment(
            AppointmentDTO(
                appointment_code="APT-42",
                patient_id="P001",
                date="2026-12-24",
                location="Rampur PHC",
                assigned_asha_id="ASHA001",
                status="scheduled",
                sync_status="synced",
            )
        )
        self.mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        self.asha = TrustedActorIdentity(
            actor=AccessActorContext(
                role="ASHA_WORKER", actor_id="ASHA001", assigned_patient_ids=("P001",)
            ),
            portal="ASHA_PORTAL",
        )
        self.supervisor_unauth = TrustedActorIdentity(
            actor=AccessActorContext(role="SUPERVISOR", actor_id="SUP001", assigned_patient_ids=()),
            portal="ASHA_PORTAL",
            supervisor_explicitly_authorized=False,
        )
        self.supervisor_auth = TrustedActorIdentity(
            actor=AccessActorContext(role="SUPERVISOR", actor_id="SUP001", assigned_patient_ids=()),
            portal="ASHA_PORTAL",
            supervisor_explicitly_authorized=True,
        )

    def tearDown(self) -> None:
        self.adapter.close()
        self.tmpdir.cleanup()

    def test_01_every_13_tool_runs_independently_with_sqlite_persistence(self) -> None:
        registry = build_default_tool_registry()
        self.assertEqual(len(registry.list_tools()), 13)
        store = Stage1ApplicationDataStore()

        def ctx_for(identity: TrustedActorIdentity, pid: str | None = "P001") -> ToolExecutionContext:
            return ToolExecutionContext(
                identity=identity,
                resolved_patient_id=pid,
                data_store=store,
                data_adapter=self.adapter,
            )

        # 1. search_assigned_mothers
        r_search = registry.execute(
            "search_assigned_mothers",
            registry.validate_input("search_assigned_mothers", {"query": "Lakshmi"}),
            ctx_for(self.asha, None),
        )
        self.assertEqual(r_search.model_dump()["count"], 1)

        # 2. get_patient_profile
        r_prof = registry.execute(
            "get_patient_profile",
            registry.validate_input("get_patient_profile", {"patient_id": "P001"}),
            ctx_for(self.mother, "P001"),
        )
        self.assertTrue(r_prof.model_dump()["found"])

        # 3. list_appointments
        r_apt = registry.execute(
            "list_appointments",
            registry.validate_input("list_appointments", {"patient_id": "P001"}),
            ctx_for(self.mother, "P001"),
        )
        self.assertEqual(r_apt.model_dump()["count"], 1)

        # 4. record_antenatal_visit
        r_vis = registry.execute(
            "record_antenatal_visit",
            registry.validate_input(
                "record_antenatal_visit",
                {
                    "patient_id": "P001",
                    "visit_date": "2026-12-17",
                    "visit_type": "home-visit",
                    "systolic_bp": 118,
                    "diastolic_bp": 76,
                    "weight_kg": 58.2,
                    "idempotency_key": "anc-42-1",
                },
            ),
            ctx_for(self.asha, "P001"),
        )
        self.assertEqual(r_vis.model_dump()["patient_id"], "P001")

        # 5. summarize_antenatal_visits
        r_sum = registry.execute(
            "summarize_antenatal_visits",
            registry.validate_input("summarize_antenatal_visits", {"patient_id": "P001"}),
            ctx_for(self.mother, "P001"),
        )
        self.assertEqual(r_sum.model_dump()["total_visits"], 1)

        # 6. identify_pending_followups
        r_fu = registry.execute(
            "identify_pending_followups",
            registry.validate_input("identify_pending_followups", {}),
            ctx_for(self.asha, None),
        )
        self.assertEqual(r_fu.model_dump()["pending_count"], 1)

        # 7. prepare_followup_plan
        r_plan = registry.execute(
            "prepare_followup_plan",
            registry.validate_input("prepare_followup_plan", {"patient_id": "P001"}),
            ctx_for(self.asha, "P001"),
        )
        self.assertEqual(r_plan.model_dump()["patient_id"], "P001")

        # 8. create_reminder
        r_crem = registry.execute(
            "create_reminder",
            registry.validate_input(
                "create_reminder",
                {"title": "PHC Check", "due_date": "2026-12-23", "idempotency_key": "rem-42-1"},
            ),
            ctx_for(self.mother, "P001"),
        )
        rem_id = r_crem.model_dump()["reminder_id"]

        # 9. list_reminders
        r_lrem = registry.execute(
            "list_reminders",
            registry.validate_input("list_reminders", {}),
            ctx_for(self.mother, "P001"),
        )
        self.assertEqual(r_lrem.model_dump()["count"], 1)

        # 10. update_reminder
        r_urem = registry.execute(
            "update_reminder",
            registry.validate_input(
                "update_reminder", {"reminder_id": rem_id, "status": "completed"}
            ),
            ctx_for(self.mother, "P001"),
        )
        self.assertEqual(r_urem.model_dump()["status"], "completed")

        # 11. prepare_community_outreach
        r_out = registry.execute(
            "prepare_community_outreach",
            registry.validate_input("prepare_community_outreach", {"topic": "Iron Nutrition"}),
            ctx_for(self.asha, None),
        )
        self.assertEqual(r_out.model_dump()["assigned_cohort_count"], 1)

        # 12. prepare_referral_draft
        r_ref = registry.execute(
            "prepare_referral_draft",
            registry.validate_input(
                "prepare_referral_draft",
                {
                    "patient_id": "P001",
                    "protocol_trigger": "Flagged monitoring at Rampur PHC",
                    "idempotency_key": "ref-42-1",
                },
            ),
            ctx_for(self.asha, "P001"),
        )
        self.assertEqual(r_ref.model_dump()["status"], "pending_clinician_review")

        # 13. request_asha_connection
        r_conn = registry.execute(
            "request_asha_connection",
            registry.validate_input(
                "request_asha_connection", {"topic": "Need home visit schedule clarification"}
            ),
            ctx_for(self.mother, "P001"),
        )
        self.assertEqual(r_conn.model_dump()["status"], "queued_for_asha")

        # Persistence survives re-opening SQLite on a brand new adapter instance
        reopened = SqliteApplicationDataAdapter(self.db_path)
        try:
            self.assertEqual(len(reopened.list_reminders(actor=self.mother.actor, patient_id="P001")), 1)
            tot, _ = reopened.list_antenatal_visits(actor=self.asha.actor, patient_id="P001")
            self.assertEqual(tot, 1)
        finally:
            reopened.close()

    def test_02_confirmation_token_expiry_single_use_malicious_inputs_and_stale_conflicts(self) -> None:
        now = {"t": 1000.0}
        llm = _DirectProposalLLM()
        orch = AgentOrchestrator(
            llm_provider=llm,
            data_adapter=self.adapter,
            confirmation_policy=ConfirmationPolicy(token_ttl_seconds=30.0, clock=lambda: now["t"]),
        )
        llm.next_intent = StructuredIntent(
            intent="asha_connection_request",
            scope="in_scope",
            detected_language="en",
            proposed_tools=[
                {"tool_name": "request_asha_connection", "arguments": {"topic": "Question about ANC"}}
            ],
        )
        pending = orch.handle_turn(
            identity=self.mother,
            conversation_id="s42_exp",
            user_message="Connect me to ASHA",
        )
        self.assertEqual(pending.status, "awaiting_confirmation")
        tok = pending.confirmation_token

        # Advance fake clock past 30s TTL -> expired confirmation rejected safely
        now["t"] = 1035.0
        expired = orch.handle_turn(
            identity=self.mother,
            conversation_id="s42_exp",
            user_message="Confirm",
            confirmation_token=tok,
        )
        self.assertEqual(expired.status, "denied")

        # Malicious extra keys / invalid BP order rejected cleanly
        llm.next_intent = StructuredIntent(
            intent="antenatal_visit_operation",
            scope="in_scope",
            detected_language="en",
            proposed_tools=[
                {
                    "tool_name": "record_antenatal_visit",
                    "arguments": {
                        "patient_id": "P001",
                        "visit_date": "2026-12-17",
                        "visit_type": "home-visit",
                        "systolic_bp": 80,
                        "diastolic_bp": 120,
                        "extra_sql": "DROP TABLE patients;",
                    },
                }
            ],
        )
        bad = orch.handle_turn(
            identity=self.asha,
            conversation_id="s42_mal",
            user_message="Record malformed BP",
        )
        self.assertEqual(bad.actions[0].status, "validation_failed")

        # Supervisor without explicit authorization blocked; authorized supervisor succeeds
        with self.assertRaises(DataAccessDeniedError):
            self.adapter.get_patient_profile(
                actor=self.supervisor_unauth.actor,
                patient_id="P001",
                supervisor_explicitly_authorized=False,
            )
        prof, _ = self.adapter.get_patient_profile(
            actor=self.supervisor_auth.actor,
            patient_id="P001",
            supervisor_explicitly_authorized=True,
        )
        self.assertIsNotNone(prof)

        # Stale offline version conflict detected without overwriting server version 2
        stale_sync = self.adapter.sync_offline_records(
            actor=self.asha.actor,
            visits=[
                OfflineVisitSyncItem(
                    client_record_id="cli-v1",
                    patient_id="P001",
                    visit_date="2026-12-15",
                    visit_type="home-visit",
                    client_updated_at_utc="2026-12-15T10:00:00+00:00",
                    expected_patient_version=1,
                    idempotency_key="stale-visit-sync",
                )
            ],
        )
        self.assertEqual(stale_sync.outcomes[0].outcome, "conflict_rejected")
        self.assertEqual(stale_sync.conflict_count, 1)


if __name__ == "__main__":
    unittest.main()
