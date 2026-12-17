"""Stage 4.5 API Security Headers, CORS, Rate Limiting & Static Secret Hygiene Tests."""

from __future__ import annotations

import os
import re
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from agent.app.api.security_middleware import (
    RateLimitRule,
    SlidingWindowRateLimiter,
    install_api_security,
    resolve_allowed_cors_origins,
)
from agent.app.main import create_agent_app
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestStage45SecurityHardening(unittest.TestCase):
    """Validates HTTP headers, rate limiting, strict production CORS, and secret hygiene."""

    def test_01_security_headers_present_on_responses(self) -> None:
        auth = DevOnlyAuthAdapter(PatientAssignmentRegistry())
        app = create_agent_app(auth_provider=auth)
        client = TestClient(app)

        resp = client.get("/api/assistant/health", headers={"x-forwarded-proto": "https"})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(resp.headers.get("x-frame-options"), "DENY")
        self.assertEqual(resp.headers.get("referrer-policy"), "no-referrer")
        self.assertEqual(resp.headers.get("cache-control"), "no-store")
        self.assertIn("default-src 'none'", resp.headers.get("content-security-policy", ""))
        self.assertIn("max-age=31536000", resp.headers.get("strict-transport-security", ""))

    def test_02_rate_limiter_enforces_429_cleanly(self) -> None:
        from fastapi import FastAPI

        mini = FastAPI()

        @mini.get("/ping")
        def ping():
            return {"ok": True}

        limiter = SlidingWindowRateLimiter(default_rule=RateLimitRule(max_requests=3, window_seconds=60))
        install_api_security(mini, rate_limiter=limiter, include_cors=False)
        client = TestClient(mini)

        for _ in range(3):
            self.assertEqual(client.get("/ping").status_code, 200)
        blocked = client.get("/ping")
        self.assertEqual(blocked.status_code, 429)
        self.assertTrue(blocked.headers.get("retry-after"))

    def test_03_production_cors_rejects_wildcard_or_plain_http(self) -> None:
        prev = os.environ.get("MOTHER_ALLOWED_ORIGINS")
        try:
            os.environ["MOTHER_ALLOWED_ORIGINS"] = "*"
            with self.assertRaises(ValueError):
                resolve_allowed_cors_origins(environment="production")
            os.environ["MOTHER_ALLOWED_ORIGINS"] = "http://insecure.example.com"
            with self.assertRaises(ValueError):
                resolve_allowed_cors_origins(environment="staging")
            os.environ["MOTHER_ALLOWED_ORIGINS"] = "https://mother.nhm.example.in"
            self.assertEqual(
                resolve_allowed_cors_origins(environment="production"),
                ["https://mother.nhm.example.in"],
            )
        finally:
            if prev is None:
                os.environ.pop("MOTHER_ALLOWED_ORIGINS", None)
            else:
                os.environ["MOTHER_ALLOWED_ORIGINS"] = prev

    def test_04_frontend_src_and_gitignore_free_of_secrets(self) -> None:
        gitignore = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn(".env", gitignore)
        self.assertIn(".env.*", gitignore)

        forbidden_secret_re = re.compile(
            r"(AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{20,}|VITE_GEMINI_API_KEY|VITE_MOTHER_LLM_API_KEY|VITE_OPENAI_API_KEY)"
        )
        for path in (REPO_ROOT / "src").rglob("*"):
            if path.is_file() and path.suffix in (".ts", ".tsx", ".js", ".mjs"):
                content = path.read_text(encoding="utf-8", errors="ignore")
                self.assertIsNone(
                    forbidden_secret_re.search(content),
                    f"Potential exposed secret or forbidden VITE secret var found in {path}",
                )


if __name__ == "__main__":
    unittest.main()
