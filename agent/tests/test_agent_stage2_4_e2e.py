"""End-to-end tests against the REAL local FastAPI server (ml.api.app + agent routes)."""

from __future__ import annotations

import socket
import threading
import time
import unittest

import httpx
import uvicorn

from ml.api.app import create_app


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class _NoSignalUvicornServer(uvicorn.Server):
    """Uvicorn server subclass allowing clean execution inside a test background thread."""

    def install_signal_handlers(self) -> None:
        return None


class TestStage24RealFastApiEndToEnd(unittest.TestCase):
    """Starts an actual Uvicorn/FastAPI HTTP server and verifies real socket E2E flows."""

    server: _NoSignalUvicornServer
    thread: threading.Thread
    base_url: str

    @classmethod
    def setUpClass(cls) -> None:
        port = _find_free_port()
        cls.base_url = f"http://127.0.0.1:{port}"
        app = create_app()
        config = uvicorn.Config(
            app,
            host="127.0.0.1",
            port=port,
            log_level="warning",
        )
        cls.server = _NoSignalUvicornServer(config)
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()

        deadline = time.monotonic() + 10.0
        while time.monotonic() < deadline:
            try:
                r = httpx.get(
                    f"{cls.base_url}/api/assistant/health",
                    timeout=1.0,
                    trust_env=False,
                )
                if r.status_code == 200:
                    break
            except Exception:
                time.sleep(0.1)
        else:
            raise RuntimeError("Local FastAPI E2E server did not start within timeout.")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.should_exit = True
        cls.thread.join(timeout=5.0)

    def test_01_live_unified_fastapi_serves_health_languages_and_auth_session(self) -> None:
        with httpx.Client(base_url=self.base_url, timeout=5.0, trust_env=False) as client:
            ml_h = client.get("/api/ml/health")
            self.assertEqual(ml_h.status_code, 200)

            asst_h = client.get("/api/assistant/health")
            self.assertEqual(asst_h.status_code, 200)
            h_json = asst_h.json()
            self.assertEqual(h_json["status"], "provider_not_configured")
            self.assertFalse(h_json["llm_configured"])
            self.assertEqual(h_json["recommended_provider"]["recommended_provider"], "gemini")

            langs = client.get("/api/assistant/languages")
            self.assertEqual(langs.status_code, 200)
            self.assertEqual(
                {item["code"] for item in langs.json()["languages"]},
                {"en", "kn", "ml", "hi", "tcy"},
            )

            # Unauthenticated /api/assistant/message must return HTTP 401
            unauth = client.post(
                "/api/assistant/message",
                json={"conversation_id": "e2e-unauth", "message": "Hello"},
            )
            self.assertEqual(unauth.status_code, 401)

    def test_02_live_http_mother_and_asha_auth_escalation_sync_and_isolation(self) -> None:
        with httpx.Client(base_url=self.base_url, timeout=5.0, trust_env=False) as client:
            # 1. Mint real server-verified bearer token for Mother P001
            tok_m = client.post(
                "/api/ml/dev-auth/session",
                json={"role": "MOTHER", "actor_id": "P001"},
            )
            self.assertEqual(tok_m.status_code, 200)
            m_headers = {"Authorization": f"Bearer {tok_m.json()['access_token']}"}

            # 2. Capabilities reflect strictly Mother role tools
            caps = client.get("/api/assistant/capabilities", headers=m_headers).json()
            self.assertEqual(caps["derived_role"], "MOTHER")
            m_tool_names = {t["name"] for t in caps["available_tools"]}
            self.assertIn("list_appointments", m_tool_names)
            self.assertNotIn("record_antenatal_visit", m_tool_names)

            # 3. Normal message when LLM unconfigured returns honest provider_unavailable over live HTTP
            msg_unconf = client.post(
                "/api/assistant/message",
                headers=m_headers,
                json={"conversation_id": "e2e-m-1", "message": "When is my next appointment?"},
            )
            self.assertEqual(msg_unconf.status_code, 200)
            self.assertEqual(msg_unconf.json()["status"], "provider_unavailable")

            # 4. Pre-LLM obstetric danger sign STILL escalates immediately over live HTTP even when LLM unconfigured!
            msg_emerg = client.post(
                "/api/assistant/message",
                headers=m_headers,
                json={"conversation_id": "e2e-m-2", "message": "I have heavy vaginal bleeding"},
            )
            self.assertEqual(msg_emerg.status_code, 200)
            emerg_json = msg_emerg.json()
            self.assertEqual(emerg_json["status"], "escalated")
            self.assertTrue(emerg_json["safety_flags"]["danger_sign_escalated"])
            self.assertFalse(emerg_json["safety_flags"]["declares_patient_safe"])

            # 5. Authenticated ASHA001 session cannot access Mother conversation_id or unassigned P031 sync
            tok_a = client.post(
                "/api/ml/dev-auth/session",
                json={"role": "ASHA_WORKER", "actor_id": "ASHA001"},
            )
            self.assertEqual(tok_a.status_code, 200)
            a_headers = {"Authorization": f"Bearer {tok_a.json()['access_token']}"}

            hijack = client.post(
                "/api/assistant/message",
                headers=a_headers,
                json={"conversation_id": "e2e-m-1", "message": "Show her chat"},
            )
            self.assertEqual(hijack.status_code, 200)
            self.assertEqual(hijack.json()["status"], "denied")

            sync_unauth = client.post(
                "/api/assistant/sync",
                headers=a_headers,
                json={
                    "visits": [
                        {
                            "client_record_id": "v-e2e-unauth",
                            "patient_id": "P999",
                            "visit_date": "2026-12-17",
                            "visit_type": "home-visit",
                            "client_updated_at_utc": "2026-12-17T02:00:00+00:00",
                        }
                    ]
                },
            )
            self.assertEqual(sync_unauth.status_code, 200)
            self.assertEqual(sync_unauth.json()["failed_count"], 1)


if __name__ == "__main__":
    unittest.main()
