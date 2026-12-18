"""Stage 5 tests: Real ML Model 1 & Model 2 integration, staleness/gaps, ordinal context & RBAC."""

from __future__ import annotations

import unittest

from agent.app.core.intent_models import ProposedToolCall, StructuredIntent
from agent.app.core.orchestrator import (
    AgentOrchestrator,
    build_default_tool_registry,
)
from agent.app.data.dev_seed import (
    build_dev_synthetic_clinic_store,
    seed_dev_clinic_sqlite_if_empty,
)
from agent.app.data.sqlite_adapter import SqliteApplicationDataAdapter
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.integration.schemas.common_types import AccessActorContext


class _ScriptedMlTestProvider(LLMProvider):
    """Deterministic LLM stub routing natural ASHA risk queries to ML tools without mocks on ML models."""

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="scripted_stage5",
            is_configured=True,
            supports_offline=True,
            supported_text_languages=("en", "kn", "ml", "hi", "tcy"),
            supports_mixed_language=False,
            model_name="scripted-stage5",
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> StructuredIntent:
        text = request.user_message.lower()
        if "mothers at risk" in text or "risk today" in text or "cohort risk" in text:
            return StructuredIntent(
                intent="patient_record_enquiry",
                scope="in_scope",
                confidence=0.95,
                detected_language="en",
                proposed_tools=[
                    ProposedToolCall(
                        tool_name="get_cohort_risk_status",
                        arguments={"filter_mode": "all", "limit": 12},
                        reasoning_summary="Inspect cohort ML & warning status",
                    )
                ],
            )
        if "second patient" in text or "why is" in text or "flagged" in text or "ml risk" in text:
            args: dict[str, object] = {}
            for candidate in ("P001", "P002", "P003", "P009", "P010", "P031"):
                if candidate.lower() in text:
                    args["patient_id"] = candidate
                    break
            return StructuredIntent(
                intent="patient_record_enquiry",
                scope="in_scope",
                confidence=0.93,
                detected_language="en",
                proposed_tools=[
                    ProposedToolCall(
                        tool_name="get_patient_ml_risk",
                        arguments=args,
                        reasoning_summary="Inspect patient ML screening & recorded factors",
                    )
                ],
            )
        return StructuredIntent(
            intent="general_conversation",
            scope="in_scope",
            confidence=0.7,
            detected_language="en",
            response_text="Ready to assist.",
        )

    def generate_response(self, request: LLMGenerationRequest) -> str:
        results = list(request.tool_execution_results or ())
        if not results:
            return "No tool data returned."
        first = results[0]
        if first.get("status") != "executed":
            return f"Blocked or denied: {first.get('summary')}"
        res = first.get("result") or {}
        if first.get("tool_name") == "get_cohort_risk_status":
            return (
                f"Evaluated {res.get('total_assigned_evaluated')} assigned mothers: "
                f"{res.get('ml_high_risk_count')} experimental ML High Risk, "
                f"{res.get('clinical_warning_count')} with recorded clinical warnings, "
                f"{res.get('incomplete_data_count')} with missing measurements, "
                f"{res.get('outdated_data_count')} with outdated measurements. "
                f"{res.get('experimental_disclaimer')}"
            )
        if first.get("tool_name") == "get_patient_ml_risk":
            m1 = res.get("model_1_prediction") or {}
            m2 = res.get("model_2_prediction") or {}
            return (
                f"Patient {res.get('patient_id')}: Care status={res.get('care_status')}, "
                f"Model 1={m1.get('predicted_label')} ({m1.get('status')}), "
                f"Model 2={m2.get('predicted_label')} ({m2.get('status')}), "
                f"Missing fields={res.get('missing_fields')}, "
                f"Outdated={res.get('measurements_are_outdated')}, "
                f"Clinical warnings={res.get('recorded_clinical_warnings')}. "
                f"{res.get('experimental_disclaimer')}"
            )
        return str(first.get("summary") or "Completed.")


def _asha_001_identity() -> TrustedActorIdentity:
    return TrustedActorIdentity(
        portal="ASHA_PORTAL",
        actor=AccessActorContext(
            role="ASHA_WORKER",
            actor_id="ASHA001",
            assigned_patient_ids=tuple(f"P{i:03d}" for i in range(1, 11)),
        ),
    )


class Stage5MlIntegrationTests(unittest.TestCase):
    def test_baseline_default_registry_remains_13_tools(self) -> None:
        self.assertEqual(len(build_default_tool_registry().list_tools()), 13)

    def test_asha_cohort_ml_and_ordinal_second_patient_flow(self) -> None:
        orch = AgentOrchestrator(
            llm_provider=_ScriptedMlTestProvider(),
            data_store=build_dev_synthetic_clinic_store(),
        )
        identity = _asha_001_identity()

        turn1 = orch.handle_turn(
            identity=identity,
            conversation_id="conv-asha-s5-1",
            user_message="Are any mothers at risk today?",
        )
        self.assertEqual(turn1.status, "completed")
        self.assertEqual(len(turn1.actions), 1)
        self.assertEqual(turn1.actions[0].status, "executed", turn1.actions[0].summary)
        cohort_res = turn1.actions[0].result
        self.assertIsNotNone(cohort_res)
        assert cohort_res is not None
        self.assertGreaterEqual(cohort_res["total_assigned_evaluated"], 10)
        self.assertGreaterEqual(cohort_res["ml_high_risk_count"], 1)
        self.assertGreaterEqual(cohort_res["incomplete_data_count"], 1)
        self.assertGreaterEqual(cohort_res["outdated_data_count"], 1)
        ordered = cohort_res["ordered_patient_ids"]
        self.assertGreaterEqual(len(ordered), 2)

        # Follow-up referring to "second patient" resolves cleanly from ordered list
        turn2 = orch.handle_turn(
            identity=identity,
            conversation_id="conv-asha-s5-1",
            user_message="Tell me more about the second patient",
        )
        self.assertEqual(turn2.status, "completed")
        self.assertEqual(turn2.actions[0].tool_name, "get_patient_ml_risk")
        p_res = turn2.actions[0].result
        self.assertIsNotNone(p_res)
        assert p_res is not None
        self.assertEqual(p_res["patient_id"], ordered[1])
        self.assertIn("experimental", p_res["experimental_disclaimer"].lower())

    def test_patient_ml_honesty_incomplete_outdated_and_high_risk(self) -> None:
        orch = AgentOrchestrator(
            llm_provider=_ScriptedMlTestProvider(),
            data_store=build_dev_synthetic_clinic_store(),
        )
        identity = _asha_001_identity()

        # P002: real Model 2 High Risk + clinical warning indicators + prediction timestamp
        r_p002 = orch.handle_turn(
            identity=identity,
            conversation_id="conv-asha-p002",
            user_message="Why is P002 flagged for ML risk?",
        )
        p2_res = r_p002.actions[0].result or {}
        self.assertEqual(p2_res["model_2_prediction"]["status"], "experimental_prediction")
        self.assertEqual(str(p2_res["model_2_prediction"]["predicted_label"]).lower(), "high risk")
        self.assertTrue(p2_res["prediction_timestamp_utc"])
        self.assertTrue(p2_res["recorded_clinical_warnings"])
        self.assertEqual(p2_res["missing_fields"], [])
        self.assertIn("NOT clinically validated".lower(), p2_res["experimental_disclaimer"].lower())

        # P003: incomplete vitals -> Model 2 returns incomplete_input, missing_fields listed, never invented
        r_p003 = orch.handle_turn(
            identity=identity,
            conversation_id="conv-asha-p003",
            user_message="Check ML risk for P003",
        )
        p3_res = r_p003.actions[0].result or {}
        self.assertEqual(p3_res["model_2_prediction"]["status"], "incomplete_input")
        self.assertIsNone(p3_res["model_2_prediction"]["predicted_label"])
        self.assertIn("SystolicBP", p3_res["missing_fields"])
        self.assertEqual(p3_res["model_1_prediction"]["status"], "experimental_prediction")

        # P009: outdated >30 days vitals flagged explicitly
        r_p009 = orch.handle_turn(
            identity=identity,
            conversation_id="conv-asha-p009",
            user_message="Check ML risk for P009",
        )
        p9_res = r_p009.actions[0].result or {}
        self.assertTrue(p9_res["measurements_are_outdated"])

    def test_cross_asha_rbac_and_sqlite_persistence_roundtrip(self) -> None:
        sqlite_adapter = SqliteApplicationDataAdapter(":memory:")
        try:
            seed_dev_clinic_sqlite_if_empty(sqlite_adapter)
            orch = AgentOrchestrator(
                llm_provider=_ScriptedMlTestProvider(),
                data_adapter=sqlite_adapter,
            )
            identity = _asha_001_identity()

            # Unassigned patient P031 (belongs to ASHA004) must be denied cleanly
            denied = orch.handle_turn(
                identity=identity,
                conversation_id="conv-asha-rbac",
                user_message="Check ML risk for P031",
            )
            self.assertEqual(denied.actions[0].status, "denied")

            # Assigned patient P002 persisted in SQLite evaluates Model 2 cleanly
            ok = orch.handle_turn(
                identity=identity,
                conversation_id="conv-asha-sqlite-ok",
                user_message="Check ML risk for P002",
            )
            self.assertEqual(ok.actions[0].status, "executed")
            self.assertEqual(
                str((ok.actions[0].result or {})["model_2_prediction"]["predicted_label"]).lower(),
                "high risk",
            )
        finally:
            sqlite_adapter.close()


if __name__ == "__main__":
    unittest.main()
