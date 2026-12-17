"""Stage 2.3 deterministic tests for SQLite persistence, RBAC, duplicates & sync."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.data.models import (
    AppointmentDTO,
    DataAccessDeniedError,
    DuplicateSubmissionError,
    OfflineReminderSyncItem,
    OfflineVisitSyncItem,
    PatientRecordDTO,
)
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.main import create_agent_app
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry
from ml.integration.schemas.common_types import AccessActorContext


class _CapturingLLMProvider(LLMProvider):
    """Test double capturing exact redacted prompts forwarded to LLM."""

    def __init__(self, intent_fn) -> None:
        self._intent_fn = intent_fn
        self.captured_requests: list[LLMGenerationRequest] = []

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="mock_stage2_3_data",
            is_configured=True,
            supports_offline=False,
            model_name="mock-data-nlu",
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        self.captured_requests.append(request)
        return self._intent_fn(request)

    def generate_response(self, request: LLMGenerationRequest) -> str:
        self.captured_requests.append(request)
        if request.tool_execution_results:
            res = request.tool_execution_results[0]
            return f"Processed {res.get('tool_name')} ({res.get('status')})."
        return "Completed."


def _seed_sqlite(db_path: Path) -> SqliteApplicationDataAdapter:
    adapter = SqliteApplicationDataAdapter(db_path)
    adapter.upsert_patient(
        PatientRecordDTO(
            patient_id="P001",
            full_name="Lakshmi Devi",
            village="Rampur Central",
            gestational_week=30,
            trimester="Third",
            edd="2027-02-15",
            assigned_asha_id="ASHA001",
            care_status="follow-up",
            next_visit="2026-12-24",
            updated_at_utc="2026-12-10T10:00:00+00:00",
            version=2,
            sync_status="synced",
        )
    )
    adapter.upsert_patient(
        PatientRecordDTO(
            patient_id="P031",
            full_name="Kavita Naik",
            village="Nandpur Hamlet",
            gestational_week=24,
            trimester="Second",
            edd="2027-03-25",
            assigned_asha_id="ASHA004",
            care_status="flagged",
            next_visit="2026-12-20",
            updated_at_utc="2026-12-10T10:00:00+00:00",
            version=1,
            sync_status="synced",
        )
    )
    adapter.upsert_appointment(
        AppointmentDTO(
            appointment_code="APT-001",
            patient_id="P001",
            date="2026-12-24",
            location="Rampur Sub-Centre",
            assigned_asha_id="ASHA001",
            status="scheduled",
            sync_status="synced",
        )
    )
    return adapter


class TestStage23PersistentDataIntegration(unittest.TestCase):
    """Covers SQLite persistence, RBAC boundary checks, duplicate/conflict guards & sync."""

    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmpdir.name) / "mother_stage2_3.db"
        self.adapter = _seed_sqlite(self.db_path)

        self.mother_p001 = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001"),
            portal="MOTHER",
        )
        self.asha_001 = TrustedActorIdentity(
            actor=AccessActorContext(
                role="ASHA_WORKER",
                actor_id="ASHA001",
                assigned_patient_ids=("P001",),
            ),
            portal="ASHA_PORTAL",
        )
        self.implicit_supervisor = AccessActorContext(role="SUPERVISOR", actor_id="SUP001")

    def tearDown(self) -> None:
        self.adapter.close()
        self._tmpdir.cleanup()

    def test_01_mother_self_only_and_unauthorised_access_blocked_at_boundary(self) -> None:
        # Mother can read her own persistent record
        pat, missing = self.adapter.get_patient_profile(
            actor=self.mother_p001.actor,
            patient_id="P001",
        )
        self.assertIsNotNone(pat)
        assert pat is not None
        self.assertEqual(pat.patient_id, "P001")
        self.assertIn("antenatal_visit_records", missing)

        # Mother blocked from reading another mother directly at adapter layer
        with self.assertRaises(DataAccessDeniedError):
            self.adapter.get_patient_profile(
                actor=self.mother_p001.actor,
                patient_id="P031",
            )

        # Implicit supervisor (without explicit flag) rejected at adapter boundary
        with self.assertRaises(DataAccessDeniedError):
            self.adapter.search_assigned_mothers(
                actor=self.implicit_supervisor,
                supervisor_explicitly_authorized=False,
            )

    def test_02_asha_assigned_access_and_revoked_assignment_revalidation(self) -> None:
        # ASHA001 can read assigned P001 initially, cannot read P031
        cohort = self.adapter.search_assigned_mothers(actor=self.asha_001.actor)
        self.assertEqual([p.patient_id for p in cohort], ["P001"])
        with self.assertRaises(DataAccessDeniedError):
            self.adapter.list_antenatal_visits(actor=self.asha_001.actor, patient_id="P031")

        # Multi-turn agent caches P001, then live DB reassigns P001 to ASHA002
        def _nlu(req: LLMGenerationRequest) -> dict[str, Any]:
            if "p001" in req.user_message.lower():
                return {
                    "intent": "patient_record_enquiry",
                    "proposed_tools": [
                        {"tool_name": "get_patient_profile", "arguments": {"patient_id": "P001"}}
                    ],
                }
            return {
                "intent": "antenatal_visit_operation",
                "proposed_tools": [{"tool_name": "summarize_antenatal_visits", "arguments": {}}],
            }

        orch = AgentOrchestrator(
            llm_provider=_CapturingLLMProvider(_nlu),
            data_adapter=self.adapter,
        )
        r1 = orch.handle_turn(
            identity=self.asha_001,
            conversation_id="conv-revoke",
            user_message="Show P001 profile",
        )
        self.assertEqual(r1.status, "completed")

        # Simulate DB assignment transfer while ASHA001 still holds older cached token claim
        self.adapter.upsert_patient(
            PatientRecordDTO(
                patient_id="P001",
                full_name="Lakshmi Devi",
                village="Rampur Central",
                gestational_week=30,
                trimester="Third",
                edd="2027-02-15",
                assigned_asha_id="ASHA002",
                care_status="follow-up",
                next_visit="2026-12-24",
                updated_at_utc="2026-12-17T01:00:00+00:00",
                version=3,
                sync_status="synced",
            )
        )
        r2 = orch.handle_turn(
            identity=self.asha_001,
            conversation_id="conv-revoke",
            user_message="Show her previous visits",
        )
        self.assertEqual(r2.status, "denied")
        self.assertEqual(r2.actions[0].status, "denied")
        self.assertIsNone(orch.context_store._sessions["conv-revoke"].active_patient_id)

    def test_03_persistence_across_restart_and_confirmation_flow(self) -> None:
        # Turn 1 + confirmation writes reminder + ANC visit to SQLite via AgentOrchestrator
        def _nlu(req: LLMGenerationRequest) -> dict[str, Any]:
            if "record" in req.user_message.lower():
                return {
                    "intent": "antenatal_visit_operation",
                    "proposed_tools": [
                        {
                            "tool_name": "record_antenatal_visit",
                            "arguments": {
                                "patient_id": "P001",
                                "visit_date": "2026-12-17",
                                "visit_type": "home-visit",
                                "systolic_bp": 116,
                                "diastolic_bp": 74,
                                "weight_kg": 60.5,
                            },
                        }
                    ],
                }
            if "appointment" in req.user_message.lower():
                return {
                    "intent": "appointment_enquiry",
                    "proposed_tools": [{"tool_name": "list_appointments", "arguments": {}}],
                }
            return {
                "intent": "reminder_creation",
                "proposed_tools": [
                    {
                        "tool_name": "create_reminder",
                        "arguments": {"title": "Pack ANC card", "due_date": "previous day"},
                    }
                ],
            }

        orch1 = AgentOrchestrator(
            llm_provider=_CapturingLLMProvider(_nlu),
            data_adapter=self.adapter,
        )
        # Sensitive ANC write requires confirmation first (nothing written yet)
        pending = orch1.handle_turn(
            identity=self.asha_001,
            conversation_id="persist-visit",
            user_message="Record P001 home visit",
        )
        self.assertEqual(pending.status, "awaiting_confirmation")
        cnt_before, _ = self.adapter.list_antenatal_visits(
            actor=self.asha_001.actor, patient_id="P001"
        )
        self.assertEqual(cnt_before, 0)

        confirmed = orch1.handle_turn(
            identity=self.asha_001,
            conversation_id="persist-visit",
            user_message="Confirm",
            confirmation_token=pending.confirmation_token,
        )
        self.assertEqual(confirmed.status, "completed")

        # Mother checks appointment then creates follow-up reminder using real tool output anchor
        orch1.handle_turn(
            identity=self.mother_p001,
            conversation_id="persist-rem",
            user_message="When is my next appointment?",
        )
        r_rem = orch1.handle_turn(
            identity=self.mother_p001,
            conversation_id="persist-rem",
            user_message="Remind me the previous day",
        )
        self.assertEqual(r_rem.actions[0].result["due_date"], "2026-12-23")  # type: ignore[index]

        # Close SQLite adapter and open a brand-new instance from the SAME .db file
        self.adapter.close()
        reopened = SqliteApplicationDataAdapter(self.db_path)
        try:
            total, visits = reopened.list_antenatal_visits(
                actor=self.mother_p001.actor,
                patient_id="P001",
            )
            self.assertEqual(total, 1)
            self.assertEqual(visits[0].systolic_bp, 116)
            self.assertEqual(visits[0].visit_date, "2026-12-17")

            # Duplicate reminder prevention must ALSO catch existing persisted SQLite row after restart!
            with self.assertRaises(DuplicateSubmissionError):
                reopened.create_reminder(
                    actor=self.mother_p001.actor,
                    patient_id="P001",
                    title="Pack ANC card",
                    due_date="2026-12-23",
                )
        finally:
            reopened.close()
            self.adapter = SqliteApplicationDataAdapter(self.db_path)

    def test_04_duplicate_anc_and_duplicate_reminder_prevented_via_orchestrator(self) -> None:
        # First save visit cleanly
        self.adapter.record_antenatal_visit(
            actor=self.asha_001.actor,
            patient_id="P001",
            visit_date="2026-12-17",
            visit_type="home-visit",
            systolic_bp=118,
            diastolic_bp=76,
            weight_kg=59.0,
        )
        # Second identical visit raises DuplicateSubmissionError -> orchestrator validation_failed (no silent dupe)
        def _nlu(_req: LLMGenerationRequest) -> dict[str, Any]:
            return {
                "intent": "antenatal_visit_operation",
                "proposed_tools": [
                    {
                        "tool_name": "record_antenatal_visit",
                        "arguments": {
                            "patient_id": "P001",
                            "visit_date": "2026-12-17",
                            "visit_type": "home-visit",
                            "systolic_bp": 118,
                            "diastolic_bp": 76,
                            "weight_kg": 59.0,
                        },
                    }
                ],
            }

        orch = AgentOrchestrator(
            llm_provider=_CapturingLLMProvider(_nlu),
            data_adapter=self.adapter,
        )
        p = orch.handle_turn(
            identity=self.asha_001,
            conversation_id="dup-vis",
            user_message="Record duplicate visit",
        )
        res = orch.handle_turn(
            identity=self.asha_001,
            conversation_id="dup-vis",
            user_message="Confirm",
            confirmation_token=p.confirmation_token,
        )
        self.assertEqual(res.actions[0].status, "validation_failed")
        self.assertIn("duplicate", res.actions[0].summary.lower())
        total, _ = self.adapter.list_antenatal_visits(actor=self.asha_001.actor, patient_id="P001")
        self.assertEqual(total, 1)

    def test_05_offline_reads_sync_conflicts_idempotency_and_api_endpoint(self) -> None:
        # 1. Direct adapter conflict & idempotent replay tests
        sync_res = self.adapter.sync_offline_records(
            actor=self.asha_001.actor,
            visits=[
                # Fresh client write succeeds
                OfflineVisitSyncItem(
                    client_record_id="cli-v1",
                    patient_id="P001",
                    visit_date="2026-12-17",
                    visit_type="health-centre-visit",
                    systolic_bp=120,
                    diastolic_bp=80,
                    client_updated_at_utc="2026-12-17T02:00:00+00:00",
                    expected_patient_version=2,
                    idempotency_key="idem-visit-1",
                ),
                # Stale local timestamp (< server updated_at_utc) -> conflict_rejected!
                OfflineVisitSyncItem(
                    client_record_id="cli-v-stale",
                    patient_id="P001",
                    visit_date="2026-12-09",
                    visit_type="home-visit",
                    systolic_bp=110,
                    diastolic_bp=70,
                    client_updated_at_utc="2026-12-09T09:00:00+00:00",
                    expected_patient_version=1,
                    idempotency_key="idem-visit-stale",
                ),
                # Unassigned patient -> failed_sync (RBAC rejected at boundary)
                OfflineVisitSyncItem(
                    client_record_id="cli-v-unauth",
                    patient_id="P031",
                    visit_date="2026-12-17",
                    visit_type="home-visit",
                    client_updated_at_utc="2026-12-17T02:00:00+00:00",
                    idempotency_key="idem-visit-unauth",
                ),
            ],
            reminders=[
                OfflineReminderSyncItem(
                    client_record_id="cli-r1",
                    patient_id="P001",
                    title="Folic acid check",
                    due_date="2026-12-19",
                    client_updated_at_utc="2026-12-17T02:00:00+00:00",
                    idempotency_key="idem-rem-1",
                )
            ],
        )
        self.assertEqual(sync_res.synced_count, 2)
        self.assertEqual(sync_res.conflict_count, 1)
        self.assertEqual(sync_res.failed_count, 1)
        self.assertEqual(sync_res.outcomes[1].outcome, "conflict_rejected")
        self.assertEqual(sync_res.outcomes[2].outcome, "failed_sync")

        # Retrying same idempotency_key replays safely without creating duplicate visit
        replay = self.adapter.sync_offline_records(
            actor=self.asha_001.actor,
            visits=[
                OfflineVisitSyncItem(
                    client_record_id="cli-v1",
                    patient_id="P001",
                    visit_date="2026-12-17",
                    visit_type="health-centre-visit",
                    systolic_bp=120,
                    diastolic_bp=80,
                    client_updated_at_utc="2026-12-17T02:00:00+00:00",
                    idempotency_key="idem-visit-1",
                )
            ],
        )
        self.assertEqual(replay.synced_count, 1)
        self.assertEqual(replay.outcomes[0].outcome, "idempotent_replay")

        # 2. FastAPI POST /api/assistant/sync enforces bearer auth cleanly
        orch = AgentOrchestrator(data_adapter=self.adapter)
        app = create_agent_app(orchestrator=orch)
        client = TestClient(app)
        self.assertEqual(
            client.post("/api/assistant/sync", json={"visits": [], "reminders": []}).status_code,
            401,
        )
        health = client.get("/api/assistant/health").json()
        self.assertEqual(health["persistence_adapter"], "sqlite")
        self.assertNotIn(str(self.db_path), json.dumps(health))

        token_payload = DevOnlyAuthAdapter(PatientAssignmentRegistry()).issue_session_token(
            role="MOTHER",
            actor_id="P001",
        )
        headers = {"Authorization": f"Bearer {token_payload['access_token']}"}
        sync_http = client.post(
            "/api/assistant/sync",
            headers=headers,
            json={
                "reminders": [
                    {
                        "client_record_id": "m-rem-1",
                        "patient_id": "P001",
                        "title": "Drink water",
                        "due_date": "2026-12-21",
                        "client_updated_at_utc": "2026-12-17T03:00:00+00:00",
                        "idempotency_key": "idem-m-rem-1",
                    }
                ]
            },
        )
        self.assertEqual(sync_http.status_code, 200)
        self.assertEqual(sync_http.json()["synced_count"], 1)

    def test_06_privacy_filtering_strips_pii_from_llm_prompts_with_persistent_data(self) -> None:
        llm = _CapturingLLMProvider(
            lambda _req: {
                "intent": "patient_record_enquiry",
                "proposed_tools": [{"tool_name": "get_patient_profile", "arguments": {}}],
            }
        )
        orch = AgentOrchestrator(llm_provider=llm, data_adapter=self.adapter)
        resp = orch.handle_turn(
            identity=self.mother_p001,
            conversation_id="priv-s23",
            user_message="Show my profile summary",
        )
        self.assertEqual(resp.status, "completed")
        # Full permitted name exists locally inside action result
        self.assertEqual(resp.actions[0].result["profile"]["full_name"], "Lakshmi Devi")  # type: ignore[index]
        # External LLM prompt MUST exclude full_name & village from tool_execution_results!
        second_req = llm.captured_requests[1]
        serialized = json.dumps(second_req.tool_execution_results)
        self.assertNotIn("Lakshmi Devi", serialized)
        self.assertNotIn("Rampur Central", serialized)


if __name__ == "__main__":
    unittest.main()
