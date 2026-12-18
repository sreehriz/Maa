"""Stage 4.6 Offline-First, Sync Conflict, Revoked Assignment & Deterministic Safety Tests."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from agent.app.data.models import PatientRecordDTO
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.main import create_agent_app
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry


class TestStage46OfflineAndSync(unittest.TestCase):
    """Validates offline emergency fallback, manual /api/assistant/sync, conflicts & RBAC."""

    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(prefix="mother_s46_")
        self.db_path = Path(self.tmpdir.name) / "s46.db"
        self.adapter = SqliteApplicationDataAdapter(self.db_path)
        self.adapter.upsert_patient(
            PatientRecordDTO(
                patient_id="P001",
                full_name="Lakshmi Devi",
                village="Rampur Central",
                gestational_week=30,
                trimester="Third",
                edd="2027-02-15",
                assigned_asha_id="ASHA001",
                care_status="flagged",
                next_visit="2026-12-23",
                version=3,
                updated_at_utc="2026-12-17T10:00:00+00:00",
                sync_status="synced",
            )
        )
        self.registry = PatientAssignmentRegistry()
        self.registry.set_assigned_patients("ASHA001", ("P001",))
        self.auth = DevOnlyAuthAdapter(self.registry)

        from agent.app.core.orchestrator import AgentOrchestrator

        self.app = create_agent_app(
            orchestrator=AgentOrchestrator(data_adapter=self.adapter),
            assignment_registry=self.registry,
            auth_provider=self.auth,
        )
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.adapter.close()
        self.tmpdir.cleanup()

    def test_01_offline_emergency_works_while_ai_chat_reports_unavailable(self) -> None:
        m_tok = self.auth.issue_session_token(role="MOTHER", actor_id="P001")["access_token"]
        off_normal = self.client.post(
            "/api/assistant/message",
            headers={"Authorization": f"Bearer {m_tok}"},
            json={"conversation_id": "s46_off_1", "message": "How much iron should I eat?", "is_online": False},
        )
        self.assertEqual(off_normal.status_code, 200)
        self.assertEqual(off_normal.json()["status"], "offline_unavailable")

        off_urgent = self.client.post(
            "/api/assistant/message",
            headers={"Authorization": f"Bearer {m_tok}"},
            json={"conversation_id": "s46_off_2", "message": "I have severe vaginal bleeding", "is_online": False},
        )
        self.assertEqual(off_urgent.status_code, 200)
        self.assertEqual(off_urgent.json()["status"], "escalated")
        self.assertTrue(off_urgent.json()["safety_flags"]["danger_sign_escalated"])

    def test_02_sync_success_idempotent_retry_stale_conflict_and_revoked_assignment(self) -> None:
        a_tok = self.auth.issue_session_token(role="ASHA_WORKER", actor_id="ASHA001")["access_token"]

        sync_payload = {
            "visits": [
                {
                    "client_record_id": "v-off-1",
                    "patient_id": "P001",
                    "visit_date": "2026-12-17",
                    "visit_type": "home-visit",
                    "systolic_bp": 116,
                    "diastolic_bp": 74,
                    "weight_kg": 57.8,
                    "observations": "Offline ANC checkup",
                    "client_updated_at_utc": "2026-12-17T12:00:00+00:00",
                    "expected_patient_version": 3,
                    "idempotency_key": "idem-v-off-1",
                }
            ],
            "reminders": [
                {
                    "client_record_id": "r-off-1",
                    "patient_id": "P001",
                    "title": "Follow-up PHC visit",
                    "due_date": "2026-12-23",
                    "notes": "Bring card",
                    "client_updated_at_utc": "2026-12-17T12:00:00+00:00",
                    "idempotency_key": "idem-r-off-1",
                }
            ],
        }
        first = self.client.post(
            "/api/assistant/sync",
            headers={"Authorization": f"Bearer {a_tok}"},
            json=sync_payload,
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["synced_count"], 2)

        # Retry identical batch -> idempotent_replay without duplicate writes
        replay = self.client.post(
            "/api/assistant/sync",
            headers={"Authorization": f"Bearer {a_tok}"},
            json=sync_payload,
        )
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.json()["outcomes"][0]["outcome"], "idempotent_replay")
        self.assertEqual(replay.json()["outcomes"][1]["outcome"], "idempotent_replay")

        # Stale version conflict rejected without overwriting version 3
        stale = self.client.post(
            "/api/assistant/sync",
            headers={"Authorization": f"Bearer {a_tok}"},
            json={
                "visits": [
                    {
                        "client_record_id": "v-off-stale",
                        "patient_id": "P001",
                        "visit_date": "2026-12-16",
                        "visit_type": "home-visit",
                        "client_updated_at_utc": "2026-12-16T09:00:00+00:00",
                        "expected_patient_version": 1,
                        "idempotency_key": "idem-stale-1",
                    }
                ],
                "reminders": [],
            },
        )
        self.assertEqual(stale.status_code, 200)
        self.assertEqual(stale.json()["conflict_count"], 1)
        self.assertEqual(stale.json()["outcomes"][0]["outcome"], "conflict_rejected")

        # Assignment revoked during offline period -> queued upload rejected cleanly & cannot probe existing key
        self.registry.set_assigned_patients("ASHA001", ())
        revoked_sync = self.client.post(
            "/api/assistant/sync",
            headers={"Authorization": f"Bearer {a_tok}"},
            json={
                "visits": [
                    {
                        "client_record_id": "v-off-revoked",
                        "patient_id": "P001",
                        "visit_date": "2026-12-18",
                        "visit_type": "home-visit",
                        "client_updated_at_utc": "2026-12-18T09:00:00+00:00",
                        "idempotency_key": "idem-v-off-1",
                    }
                ],
                "reminders": [],
            },
        )
        self.assertEqual(revoked_sync.status_code, 200)
        self.assertEqual(revoked_sync.json()["failed_count"], 1)
        self.assertEqual(revoked_sync.json()["outcomes"][0]["outcome"], "failed_sync")

        # Mother blocked from syncing clinical antenatal visits
        m_tok = self.auth.issue_session_token(role="MOTHER", actor_id="P001")["access_token"]
        mother_visit = self.client.post(
            "/api/assistant/sync",
            headers={"Authorization": f"Bearer {m_tok}"},
            json=sync_payload,
        )
        self.assertEqual(mother_visit.status_code, 200)
        visit_outcome = next(o for o in mother_visit.json()["outcomes"] if o["record_kind"] == "visit")
        self.assertEqual(visit_outcome["outcome"], "failed_sync")

    def test_03_patient_roster_sync_respects_rbac_and_hydrates_new_local_mother(self) -> None:
        self.registry.set_assigned_patients("ASHA004", ("P031",))
        a1_tok = self.auth.issue_session_token(role="ASHA_WORKER", actor_id="ASHA001")["access_token"]

        # ASHA001 cannot hijack P031 already assigned to ASHA004; can sync brand-new local P999 assigned to ASHA001
        resp = self.client.post(
            "/api/assistant/sync",
            headers={"Authorization": f"Bearer {a1_tok}"},
            json={
                "visits": [],
                "reminders": [],
                "patients": [
                    {
                        "patient_id": "P031",
                        "full_name": "Unauthorized Claim",
                        "village": "Other",
                        "assigned_asha_id": "ASHA001",
                        "care_status": "routine",
                        "next_visit": "2026-12-28",
                        "client_updated_at_utc": "2026-12-18T01:00:00+00:00",
                        "version": 1,
                    },
                    {
                        "patient_id": "P999",
                        "full_name": "Local Rekha Kumari (Synthetic)",
                        "village": "Rampur Central",
                        "gestational_week": 24,
                        "trimester": "Second Trimester",
                        "assigned_asha_id": "ASHA001",
                        "care_status": "follow-up",
                        "next_visit": "2026-12-24",
                        "client_updated_at_utc": "2026-12-18T01:00:00+00:00",
                        "version": 1,
                    },
                ],
            },
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["synced_count"], 1)
        self.assertEqual(body["failed_count"], 1)
        self.assertIn("P999", self.registry.get_assigned_patients("ASHA001"))

    def test_04_dev_seed_hydrates_all_61_asha_workers_cleanly(self) -> None:
        from agent.app.data.dev_seed import build_dev_synthetic_clinic_store, seed_dev_clinic_sqlite_if_empty
        from agent.app.data.in_memory_adapter import InMemoryApplicationDataAdapter
        from ml.integration.schemas.common_types import AccessActorContext

        store = build_dev_synthetic_clinic_store()
        adapter = InMemoryApplicationDataAdapter(store)
        reg = PatientAssignmentRegistry()

        # Verify ASHA001, ASHA002, ASHA024, and ASHA061 all return real assigned cohorts
        for wid in ("ASHA001", "ASHA002", "ASHA024", "ASHA061"):
            assigned = reg.get_assigned_patients(wid)
            self.assertGreaterEqual(len(assigned), 9)
            rows = adapter.search_assigned_mothers(
                actor=AccessActorContext(
                    role="ASHA_WORKER",
                    actor_id=wid,
                    assigned_patient_ids=assigned,
                )
            )
            self.assertEqual(len(rows), len(assigned), msg=f"Missing seeded mothers for {wid}")

        with tempfile.TemporaryDirectory(prefix="mother_sqlite_seed_") as td:
            sq = SqliteApplicationDataAdapter(Path(td) / "seeded.db")
            try:
                inserted = seed_dev_clinic_sqlite_if_empty(sq)
                self.assertEqual(inserted, 609)
                sq_rows = sq.search_assigned_mothers(
                    actor=AccessActorContext(
                        role="ASHA_WORKER",
                        actor_id="ASHA024",
                        assigned_patient_ids=reg.get_assigned_patients("ASHA024"),
                    )
                )
                self.assertGreaterEqual(len(sq_rows), 10)
            finally:
                sq.close()


if __name__ == "__main__":
    unittest.main()
