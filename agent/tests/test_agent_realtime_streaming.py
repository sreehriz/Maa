"""Stage 2 & 3 Real-Time SSE Streaming Text + Incremental Speech Tests."""

from __future__ import annotations

import json
import unittest

import httpx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.main import create_agent_app
from agent.app.providers.llm.base_provider import LLMGenerationRequest
from agent.app.providers.llm.openai_compatible_provider import (
    OpenAICompatibleLLMProvider,
    OpenAICompatibleProviderConfig,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry
from ml.integration.schemas.common_types import AccessActorContext


class TestRealtimeStreamingPipeline(unittest.TestCase):
    """Validates SSE streaming LLM deltas, orchestrator event stream, and safety invariants."""

    def test_01_openai_compatible_sse_stream_response(self) -> None:
        sse_body = (
            'data: {"choices":[{"delta":{"content":"Eat iron-rich foods. "}}]}\n\n'
            'data: {"choices":[{"delta":{"content":"Attend your next ANC checkup."}}]}\n\n'
            "data: [DONE]\n\n"
        )
        provider = OpenAICompatibleLLMProvider(
            OpenAICompatibleProviderConfig(
                provider_name="gemini",
                base_url="https://generativelanguage.googleapis.com/v1beta/openai",
                model_name="gemini-2.5-flash",
                api_key=SecretStr("mock-key"),
            ),
            http_client=httpx.Client(
                transport=httpx.MockTransport(
                    lambda _r: httpx.Response(
                        200,
                        headers={"Content-Type": "text/event-stream"},
                        text=sse_body,
                    )
                )
            ),
        )
        req = LLMGenerationRequest(
            agent_type="mother_agent",
            portal_role="MOTHER",
            user_message="What should I eat?",
            preferred_language="en",
        )
        deltas = list(provider.stream_response(req))
        self.assertEqual(deltas, ["Eat iron-rich foods. ", "Attend your next ANC checkup."])

    def test_02_orchestrator_handle_turn_stream_and_fastapi_sse_endpoint(self) -> None:
        def handler(req: httpx.Request) -> httpx.Response:
            body = json.loads(req.content.decode("utf-8"))
            if body.get("stream"):
                sse_body = (
                    'data: {"choices":[{"delta":{"content":"Your next checkup is on 2026-12-26. "}}]}\n\n'
                    'data: {"choices":[{"delta":{"content":"Please carry your ANC card."}}]}\n\n'
                    "data: [DONE]\n\n"
                )
                return httpx.Response(
                    200,
                    headers={"Content-Type": "text/event-stream"},
                    text=sse_body,
                )
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "intent": "appointment_enquiry",
                                        "scope": "in_scope",
                                        "detected_language": "en",
                                        "language_uncertain": False,
                                        "proposed_tools": [
                                            {
                                                "tool_name": "list_appointments",
                                                "arguments": {"patient_id": "P001"},
                                            }
                                        ],
                                        "requested_action_class": "READ",
                                        "confidence": 0.96,
                                    }
                                )
                            }
                        }
                    ]
                },
            )

        llm = OpenAICompatibleLLMProvider(
            OpenAICompatibleProviderConfig(
                provider_name="gemini",
                base_url="https://generativelanguage.googleapis.com/v1beta/openai",
                model_name="gemini-2.5-flash",
                api_key=SecretStr("mock-key"),
            ),
            http_client=httpx.Client(transport=httpx.MockTransport(handler)),
        )
        orch = AgentOrchestrator(llm_provider=llm)
        actor = AccessActorContext(actor_id="P001", role="MOTHER")
        identity = TrustedActorIdentity(actor=actor, portal="MOTHER")

        events = list(
            orch.handle_turn_stream(
                identity=identity,
                conversation_id="conv-stream-1",
                user_message="When is my next checkup?",
                preferred_language="en",
            )
        )
        self.assertEqual(events[0]["event"], "status")
        deltas = [e["delta"] for e in events if e["event"] == "text_delta"]
        self.assertGreaterEqual(len(deltas), 2)
        final_evt = events[-1]
        self.assertEqual(final_evt["event"], "final")
        self.assertEqual(final_evt["response"]["status"], "completed")
        self.assertEqual(final_evt["response"]["actions"][0]["tool_name"], "list_appointments")

        # Danger signs escalate immediately via stream without leaking delayed unsafe text
        urgent_events = list(
            orch.handle_turn_stream(
                identity=identity,
                conversation_id="conv-stream-urgent",
                user_message="I have severe vaginal bleeding and blurred vision",
                preferred_language="en",
            )
        )
        self.assertEqual(urgent_events[-1]["event"], "final")
        self.assertEqual(urgent_events[-1]["response"]["status"], "escalated")
        self.assertTrue(urgent_events[-1]["response"]["safety_flags"]["danger_sign_escalated"])

        # FastAPI /api/assistant/message/stream SSE route enforces auth and emits SSE frames
        auth = DevOnlyAuthAdapter(PatientAssignmentRegistry())
        tok = auth.issue_session_token(role="MOTHER", actor_id="P001")["access_token"]
        app = create_agent_app(orchestrator=orch, auth_provider=auth)
        client = TestClient(app)

        unauth = client.post(
            "/api/assistant/message/stream",
            json={"conversation_id": "c1", "message": "Hello"},
        )
        self.assertEqual(unauth.status_code, 401)

        with client.stream(
            "POST",
            "/api/assistant/message/stream",
            headers={"Authorization": f"Bearer {tok}"},
            json={"conversation_id": "conv-api-stream", "message": "When is my next checkup?"},
        ) as resp:
            self.assertEqual(resp.status_code, 200)
            self.assertIn("text/event-stream", resp.headers.get("content-type", ""))
            body_text = "".join(resp.iter_text())
        self.assertIn("event: status", body_text)
        self.assertIn("event: text_delta", body_text)
        self.assertIn("event: final", body_text)


if __name__ == "__main__":
    unittest.main()
