"""Stage 3.1 Live LLM Integration & Runtime Validation test suite."""

from __future__ import annotations

import json
import os
import unittest
from typing import Any

import httpx

from agent.app.core.intent_models import StructuredIntent
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    ProviderAuthError,
    ProviderContextLengthError,
    ProviderNetworkError,
    ProviderRateLimitError,
    ProviderResponseFormatError,
    ProviderTimeoutError,
)
from agent.app.providers.llm.prompt_safety import (
    SYSTEM_PROMPT_VERSION,
    compact_conversation_history,
    redact_pii_text,
)
from agent.app.providers.llm.runtime_validator import (
    build_mocked_stage31_provider_suite,
    validate_live_provider_runtime,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from agent.app.tools.base_tool import Stage1ApplicationDataStore
from ml.integration.schemas.common_types import AccessActorContext


def _seed_stage31_store() -> Stage1ApplicationDataStore:
    store = Stage1ApplicationDataStore()
    store.patients = {
        "P001": {
            "full_name": "Lakshmi Devi",
            "village": "Rampur Central",
            "assigned_asha_id": "ASHA001",
            "status": "routine",
        },
        "P002": {
            "full_name": "Anitha Rao",
            "village": "Rampur North",
            "assigned_asha_id": "ASHA001",
            "status": "due_soon",
        },
    }
    store.appointments = {
        "P001": [
            {
                "appointment_code": "APT-001",
                "date": "2026-12-22",
                "location": "Rampur PHC",
                "status": "scheduled",
            }
        ]
    }
    store.antenatal_visits = {
        "P001": [{"visit_id": "VIS-1", "visit_date": "2026-12-01", "systolic_bp": 116, "diastolic_bp": 74}]
    }
    return store


class TestStage31LiveLLMRuntime(unittest.TestCase):
    """Validates prompt versioning, PII text redaction, provider failure modes & runtime NLU."""

    def test_01_pii_text_redaction_and_bounded_history_compaction(self) -> None:
        raw = (
            "Call me on +91 9876543210, my Aadhaar is 1234 5678 9012, email a@b.in, "
            "token mref_secretvalue12345. My BP is 120/80 at week 28 for P001."
        )
        redacted = redact_pii_text(raw)
        self.assertNotIn("9876543210", redacted)
        self.assertNotIn("1234 5678 9012", redacted)
        self.assertNotIn("a@b.in", redacted)
        self.assertNotIn("mref_secretvalue12345", redacted)
        self.assertIn("120/80", redacted)
        self.assertIn("28", redacted)
        self.assertIn("P001", redacted)

        long_history = [
            {"role": "user" if i % 2 == 0 else "assistant", "summary": f"Turn {i} note 9876543210"}
            for i in range(14)
        ]
        compacted = compact_conversation_history(long_history, max_recent=6, max_chars=900)
        self.assertEqual(compacted[0]["role"], "system")
        self.assertIn("Earlier context summary", compacted[0]["summary"])
        for entry in compacted:
            for val in entry.values():
                self.assertNotIn("9876543210", str(val))

    def test_02_provider_error_modes_and_retry_over_mock_transport(self) -> None:
        calls = {"count": 0}

        def retry_handler(request: httpx.Request) -> httpx.Response:
            calls["count"] += 1
            if calls["count"] == 1:
                return httpx.Response(503, json={"error": {"message": "transient overload"}})
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": "Checkup summary ready."}}]},
            )

        provider = build_mocked_stage31_provider_suite(retry_handler, max_retries=1)
        self.assertEqual(provider.capabilities().system_prompt_version, SYSTEM_PROMPT_VERSION)
        req = LLMGenerationRequest(
            agent_type="mother_assistant",
            portal_role="MOTHER",
            user_message="Hello",
            preferred_language="en",
        )
        out = provider.generate_response(req)
        self.assertEqual(out, "Checkup summary ready.")
        self.assertEqual(calls["count"], 2)

        error_cases = [
            (lambda _r: httpx.Response(401, json={"error": {"message": "bad key"}}), ProviderAuthError),
            (lambda _r: httpx.Response(429, json={"error": {"message": "rate limit"}}), ProviderRateLimitError),
            (
                lambda _r: httpx.Response(413, json={"error": {"message": "maximum context length exceeded"}}),
                ProviderContextLengthError,
            ),
            (
                lambda _r: httpx.Response(200, json={"choices": [{"message": {"content": "not json"}}]}),
                ProviderResponseFormatError,
            ),
        ]
        for handler, expected_exc in error_cases:
            p = build_mocked_stage31_provider_suite(handler, max_retries=0)
            with self.assertRaises(expected_exc):
                p.interpret_intent(req)

        def timeout_handler(req_obj: httpx.Request) -> httpx.Response:
            raise httpx.ReadTimeout("timed out", request=req_obj)

        def network_handler(req_obj: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("dns down", request=req_obj)

        with self.assertRaises(ProviderTimeoutError):
            build_mocked_stage31_provider_suite(timeout_handler, max_retries=0).interpret_intent(req)
        with self.assertRaises(ProviderNetworkError):
            build_mocked_stage31_provider_suite(network_handler, max_retries=0).interpret_intent(req)

    def test_03_orchestrator_runtime_validation_mother_and_asha_redact_pii(self) -> None:
        observed_payloads: list[dict[str, Any]] = []

        def orchestrator_http(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8"))
            observed_payloads.append(body)
            system_msg = body["messages"][0]["content"]
            user_msg = body["messages"][1]["content"]
            is_intent_step = "StructuredIntent" in system_msg
            actual_query = ""
            if is_intent_step and ":\n" in user_msg:
                actual_query = json.loads(user_msg.split(":\n", 1)[1]).get("untrusted_user_message", "")
            if is_intent_step and "appointment" in actual_query:
                intent = StructuredIntent(
                    intent="appointment_enquiry",
                    scope="in_scope",
                    confidence=0.95,
                    detected_language="en",
                    proposed_tools=[
                        {"tool_name": "list_appointments", "arguments": {"patient_id": "P001"}}
                    ],
                )
                return httpx.Response(
                    200,
                    json={"choices": [{"message": {"content": intent.model_dump_json()}}]},
                )
            if is_intent_step and "follow-up" in actual_query:
                intent = StructuredIntent(
                    intent="patient_record_enquiry",
                    scope="in_scope",
                    confidence=0.92,
                    detected_language="en",
                    proposed_tools=[
                        {"tool_name": "identify_pending_followups", "arguments": {}}
                    ],
                )
                return httpx.Response(
                    200,
                    json={"choices": [{"message": {"content": intent.model_dump_json()}}]},
                )
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": "Your grounded summary is ready."}}]},
            )

        provider = build_mocked_stage31_provider_suite(orchestrator_http, max_retries=0)
        orch = AgentOrchestrator(llm_provider=provider, data_store=_seed_stage31_store())

        mother = TrustedActorIdentity(
            actor=AccessActorContext(role="MOTHER", actor_id="P001", assigned_patient_ids=()),
            portal="MOTHER",
        )
        m_resp = orch.handle_turn(
            identity=mother,
            conversation_id="s31_mother_1",
            user_message="When is my next appointment? Call me on 9876543210 or 1234-5678-9012.",
        )
        self.assertEqual(m_resp.status, "completed")
        self.assertEqual(m_resp.actions[0].tool_name, "list_appointments")

        asha = TrustedActorIdentity(
            actor=AccessActorContext(
                role="ASHA_WORKER", actor_id="ASHA001", assigned_patient_ids=("P001", "P002")
            ),
            portal="ASHA_PORTAL",
        )
        a_resp = orch.handle_turn(
            identity=asha,
            conversation_id="s31_asha_1",
            user_message="Show me the mothers who need follow-up.",
        )
        self.assertEqual(a_resp.status, "completed")
        self.assertEqual(a_resp.actions[0].tool_name, "identify_pending_followups")

        serialized_outbound = json.dumps(observed_payloads)
        self.assertNotIn("9876543210", serialized_outbound)
        self.assertNotIn("1234-5678-9012", serialized_outbound)
        self.assertIn(SYSTEM_PROMPT_VERSION, observed_payloads[0]["messages"][0]["content"])

    def test_04_unconfigured_provider_reports_honest_status(self) -> None:
        report = validate_live_provider_runtime({"MOTHER_LLM_PROVIDER": "unconfigured"})
        self.assertFalse(report.is_live_configured)
        self.assertEqual(report.checks[0].status, "provider_not_configured")

    @unittest.skipUnless(
        os.environ.get("MOTHER_LLM_LIVE_TEST_ENABLED", "").lower() in ("1", "true", "yes")
        and bool(
            os.environ.get("MOTHER_LLM_API_KEY")
            or os.environ.get("GEMINI_API_KEY")
            or os.environ.get("OPENAI_API_KEY")
            or os.environ.get("GROQ_API_KEY")
        ),
        "Live external LLM test skipped unless MOTHER_LLM_LIVE_TEST_ENABLED=true and API key configured.",
    )
    def test_05_optional_real_live_provider_runtime(self) -> None:
        report = validate_live_provider_runtime()
        self.assertTrue(report.is_live_configured)
        self.assertTrue(all(chk.passed for chk in report.checks))


if __name__ == "__main__":
    unittest.main()
