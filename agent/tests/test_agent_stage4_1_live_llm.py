"""Stage 4.1 Live Gemini Validation & Local Runtime Verification suite."""

from __future__ import annotations

import os
import unittest

from agent.app.providers.llm.base_provider import ProviderConfigurationError
from agent.app.providers.llm.provider_factory import create_llm_provider_from_env
from agent.app.providers.llm.runtime_validator import (
    load_server_env_with_dotenv,
    validate_live_provider_runtime,
)


class TestStage41LiveGeminiIntegration(unittest.TestCase):
    """Validates Stage 4.1 Gemini config loading, safety invariance & gated live probe."""

    def test_01_agent_dotenv_validates_cleanly_without_exposing_secrets(self) -> None:
        env = load_server_env_with_dotenv()
        if not env.get("MOTHER_LLM_API_KEY") and not env.get("GEMINI_API_KEY"):
            self.skipTest("agent/.env has no API key configured on this machine.")
        provider = create_llm_provider_from_env(env)
        caps = provider.capabilities()
        self.assertTrue(caps.is_configured)
        self.assertEqual(caps.provider_name, "gemini")
        self.assertEqual(caps.model_name, "gemini-2.5-flash")
        self.assertNotIn("AIza", repr(provider))

    def test_02_invalid_url_and_missing_key_fail_cleanly(self) -> None:
        with self.assertRaises(ProviderConfigurationError):
            create_llm_provider_from_env(
                {
                    "MOTHER_LLM_PROVIDER": "gemini",
                    "MOTHER_LLM_BASE_URL": 'curl "https://example.org"',
                    "MOTHER_LLM_API_KEY": "placeholder-key",
                }
            )
        with self.assertRaises(ProviderConfigurationError):
            create_llm_provider_from_env(
                {
                    "MOTHER_LLM_PROVIDER": "gemini",
                    "MOTHER_LLM_BASE_URL": "https://generativelanguage.googleapis.com/v1beta/openai",
                }
            )

    @unittest.skipUnless(
        os.environ.get("MOTHER_LLM_LIVE_TEST_ENABLED", "").lower() in ("1", "true", "yes"),
        "Live Gemini test runs only when MOTHER_LLM_LIVE_TEST_ENABLED=true outside restricted network sandboxes.",
    )
    def test_03_live_gemini_end_to_end_validation(self) -> None:
        env = load_server_env_with_dotenv()
        env["MOTHER_LLM_LIVE_TEST_ENABLED"] = "true"
        report = validate_live_provider_runtime(env, comprehensive_stage4=True)
        self.assertTrue(report.is_live_configured)
        for chk in report.checks:
            self.assertTrue(chk.passed, f"{chk.check_name} failed: {chk.status} ({chk.detail})")


if __name__ == "__main__":
    unittest.main()
