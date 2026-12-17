"""Stage 2.5 authentication security, session lifecycle, OIDC JWT & fail-closed tests."""

from __future__ import annotations

import concurrent.futures
import unittest
from typing import Any

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from agent.app.auth.auth_factory import create_auth_provider_from_env
from agent.app.auth.base_auth import AuthConfigurationError
from agent.app.auth.oidc_provider import OidcJwtAuthProvider
from agent.app.auth.session_manager import SessionSecurityManager
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.main import create_agent_app
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.tools.base_tool import Stage1ApplicationDataStore
from ml.api.app import create_app as create_unified_ml_app
from ml.api.auth import DevOnlyAuthAdapter, PatientAssignmentRegistry


class _SimpleMockLLM(LLMProvider):
    def __init__(self, fn) -> None:
        self._fn = fn

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="mock_s25",
            is_configured=True,
            supports_offline=False,
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        return self._fn(request)

    def generate_response(self, request: LLMGenerationRequest) -> str:
        return f"Done ({len(request.tool_execution_results)})."


def _generate_rsa_keypair() -> tuple[str, str]:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    priv_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    pub_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")
    return priv_pem, pub_pem


def _seed_store() -> Stage1ApplicationDataStore:
    store = Stage1ApplicationDataStore()
    store.patients = {
        "P001": {
            "full_name": "Lakshmi Devi",
            "village": "Rampur Central",
            "assigned_asha_id": "ASHA001",
            "status": "routine",
        },
        "P031": {
            "full_name": "Kavita Naik",
            "village": "Nandpur",
            "assigned_asha_id": "ASHA004",
            "status": "flagged",
        },
    }
    return store


class TestStage25AuthAndSessionSecurity(unittest.TestCase):
    """Comprehensive tests covering dev vs prod fail-closed & session security."""

    def test_01_production_startup_fails_closed_when_auth_missing_or_dev(self) -> None:
        with self.assertRaises(AuthConfigurationError):
            create_auth_provider_from_env({"MOTHER_ENV": "production"})

        with self.assertRaises(AuthConfigurationError):
            create_auth_provider_from_env(
                {"MOTHER_ENV": "production", "MOTHER_AUTH_PROVIDER": "dev_only_hmac"}
            )

        with self.assertRaises(AuthConfigurationError):
            create_auth_provider_from_env(
                {
                    "MOTHER_ENV": "production",
                    "MOTHER_AUTH_PROVIDER": "oidc_jwt",
                    "MOTHER_ENABLE_DEV_AUTH": "true",
                    "MOTHER_OIDC_ISSUER": "https://auth.example.org",
                    "MOTHER_OIDC_AUDIENCE": "mother-api",
                    "MOTHER_OIDC_JWKS_URL": "https://auth.example.org/.well-known/jwks.json",
                }
            )

        # Insecure plain HTTP JWKS in production fails closed
        with self.assertRaises(AuthConfigurationError):
            create_auth_provider_from_env(
                {
                    "MOTHER_ENV": "production",
                    "MOTHER_AUTH_PROVIDER": "oidc_jwt",
                    "MOTHER_OIDC_ISSUER": "https://auth.example.org",
                    "MOTHER_OIDC_AUDIENCE": "mother-api",
                    "MOTHER_OIDC_JWKS_URL": "http://insecure.example.org/jwks.json",
                }
            )

    def test_02_unauthenticated_expired_and_tampered_tokens_rejected(self) -> None:
        fake_now = {"t": 1_700_000_000}
        sessions = SessionSecurityManager(clock=lambda: fake_now["t"])
        registry = PatientAssignmentRegistry()
        auth = DevOnlyAuthAdapter(
            registry=registry,
            ttl_seconds=60,
            session_manager=sessions,
            clock=lambda: fake_now["t"],
        )
        app = create_unified_ml_app(assignment_registry=registry, auth_provider=auth)
        client = TestClient(app)

        # Unauthenticated rejected
        self.assertEqual(
            client.post(
                "/api/assistant/message",
                json={"conversation_id": "c-sec-1", "message": "Hello"},
            ).status_code,
            401,
        )

        # Tampered signature rejected
        self.assertEqual(
            client.get(
                "/api/assistant/capabilities",
                headers={"Authorization": "Bearer eyJyb2xlIjoiQURNSU4ifQ.bad-sig"},
            ).status_code,
            401,
        )

        # Valid token works until TTL expires, then rejected with 401
        tok = client.post(
            "/api/ml/dev-auth/session",
            json={"role": "MOTHER", "actor_id": "P001"},
        ).json()["access_token"]
        self.assertEqual(
            client.get(
                "/api/assistant/capabilities",
                headers={"Authorization": f"Bearer {tok}"},
            ).status_code,
            200,
        )
        fake_now["t"] += 120
        expired_resp = client.get(
            "/api/assistant/capabilities",
            headers={"Authorization": f"Bearer {tok}"},
        )
        self.assertEqual(expired_resp.status_code, 401)
        self.assertIn("expired", expired_resp.json()["detail"].lower())

    def test_03_logout_revokes_token_and_refresh_blocks_reuse(self) -> None:
        sessions = SessionSecurityManager()
        registry = PatientAssignmentRegistry()
        auth = DevOnlyAuthAdapter(registry=registry, session_manager=sessions)
        app = create_unified_ml_app(assignment_registry=registry, auth_provider=auth)
        client = TestClient(app)

        issued = client.post(
            "/api/ml/dev-auth/session",
            json={"role": "ASHA_WORKER", "actor_id": "ASHA001"},
        ).json()
        access_token = issued["access_token"]
        refresh_token = issued["refresh_token"]

        # Refresh rotates single-use refresh_token cleanly
        rot = client.post("/api/auth/refresh", json={"refresh_token": refresh_token})
        self.assertEqual(rot.status_code, 200)
        new_access = rot.json()["access_token"]
        new_refresh = rot.json()["refresh_token"]
        self.assertNotEqual(new_refresh, refresh_token)

        # Replaying OLD rotated refresh_token detects theft & revokes entire session!
        replay = client.post("/api/auth/refresh", json={"refresh_token": refresh_token})
        self.assertEqual(replay.status_code, 401)
        self.assertIn("revoked", replay.json()["detail"].lower())
        # Even the previously rotated access/refresh tokens are now dead!
        self.assertEqual(
            client.get(
                "/api/assistant/capabilities",
                headers={"Authorization": f"Bearer {new_access}"},
            ).status_code,
            401,
        )
        self.assertEqual(
            client.post("/api/auth/refresh", json={"refresh_token": new_refresh}).status_code,
            401,
        )

        # Fresh session -> explicit logout immediately invalidates access & refresh tokens
        issued2 = client.post(
            "/api/ml/dev-auth/session",
            json={"role": "MOTHER", "actor_id": "P001"},
        ).json()
        logout_resp = client.post(
            "/api/auth/logout",
            headers={"Authorization": f"Bearer {issued2['access_token']}"},
        )
        self.assertEqual(logout_resp.status_code, 200)
        self.assertTrue(logout_resp.json()["session_revoked"])

        # Attempting reuse after logout MUST fail 401
        self.assertEqual(
            client.get(
                "/api/assistant/capabilities",
                headers={"Authorization": f"Bearer {issued2['access_token']}"},
            ).status_code,
            401,
        )
        self.assertEqual(
            client.post(
                "/api/auth/refresh",
                json={"refresh_token": issued2["refresh_token"]},
            ).status_code,
            401,
        )

    def test_04_role_change_and_revoked_assignment_enforced_server_side(self) -> None:
        sessions = SessionSecurityManager()
        registry = PatientAssignmentRegistry()
        auth = DevOnlyAuthAdapter(registry=registry, session_manager=sessions)
        orch = AgentOrchestrator(
            llm_provider=_SimpleMockLLM(
                lambda _req: {
                    "intent": "patient_record_enquiry",
                    "proposed_tools": [
                        {"tool_name": "get_patient_profile", "arguments": {"patient_id": "P001"}}
                    ],
                }
            ),
            data_store=_seed_store(),
        )
        app = create_agent_app(
            orchestrator=orch,
            assignment_registry=registry,
            auth_provider=auth,
        )
        client = TestClient(app)

        issued = auth.issue_session_token(role="ASHA_WORKER", actor_id="ASHA001")
        headers = {"Authorization": f"Bearer {issued['access_token']}"}

        # Initially assigned P001 works
        ok_res = client.post(
            "/api/assistant/message",
            headers=headers,
            json={"conversation_id": "c-reval", "message": "Show P001"},
        )
        self.assertEqual(ok_res.json()["status"], "completed")

        # Revoke P001 from ASHA001 in server registry -> live revalidation denies immediately!
        registry.set_assigned_patients("ASHA001", ("P002",))
        revoked_res = client.post(
            "/api/assistant/message",
            headers=headers,
            json={"conversation_id": "c-reval", "message": "Show P001 again"},
        )
        self.assertEqual(revoked_res.json()["status"], "denied")

        # Bumping actor role version invalidates session immediately
        sessions.bump_actor_role_version("ASHA001")
        self.assertEqual(
            client.get("/api/assistant/capabilities", headers=headers).status_code,
            401,
        )

    def test_05_oidc_rs256_jwt_verification_and_no_implicit_supervisor(self) -> None:
        priv_pem, pub_pem = _generate_rsa_keypair()
        registry = PatientAssignmentRegistry()
        sessions = SessionSecurityManager()
        oidc = OidcJwtAuthProvider(
            environment="production",
            issuer="https://idp.mother.local",
            audience="mother-backend",
            public_key_pem=pub_pem,
            assignment_registry=registry,
            session_manager=sessions,
        )
        self.assertFalse(oidc.allows_dev_session_endpoint())

        orch = AgentOrchestrator(
            llm_provider=_SimpleMockLLM(lambda _req: {"intent": "general_conversation"}),
            data_store=_seed_store(),
        )
        app = create_unified_ml_app(
            assignment_registry=registry,
            auth_provider=oidc,
        )
        client = TestClient(app)

        # Dev auth session endpoint MUST reject requests with 403 in production OIDC mode!
        dev_blocked = client.post(
            "/api/ml/dev-auth/session",
            json={"role": "MOTHER", "actor_id": "P001"},
        )
        self.assertEqual(dev_blocked.status_code, 403)

        import time

        now = int(time.time())
        # OIDC JWT with role=SUPERVISOR WITHOUT supervisor_authorized=True MUST be denied!
        implicit_sup_jwt = jwt.encode(
            {
                "sub": "SUP001",
                "role": "SUPERVISOR",
                "supervisor_authorized": False,
                "iss": "https://idp.mother.local",
                "aud": "mother-backend",
                "jti": "oidc-jti-imp",
                "iat": now,
                "exp": now + 300,
            },
            priv_pem,
            algorithm="RS256",
        )
        agent_app = create_agent_app(
            orchestrator=orch,
            assignment_registry=registry,
            auth_provider=oidc,
        )
        agent_client = TestClient(agent_app)
        denied_sup = agent_client.post(
            "/api/assistant/message",
            headers={"Authorization": f"Bearer {implicit_sup_jwt}"},
            json={"conversation_id": "oidc-sup-1", "message": "Hello"},
        )
        self.assertEqual(denied_sup.status_code, 200)
        self.assertEqual(denied_sup.json()["status"], "denied")

        # OIDC JWT WITH explicit supervisor_authorized=True succeeds
        explicit_sup_jwt = jwt.encode(
            {
                "sub": "SUP001",
                "role": "SUPERVISOR",
                "supervisor_authorized": True,
                "iss": "https://idp.mother.local",
                "aud": "mother-backend",
                "jti": "oidc-jti-exp",
                "iat": now,
                "exp": now + 300,
            },
            priv_pem,
            algorithm="RS256",
        )
        ok_sup = agent_client.post(
            "/api/assistant/message",
            headers={"Authorization": f"Bearer {explicit_sup_jwt}"},
            json={"conversation_id": "oidc-sup-2", "message": "Hello"},
        )
        self.assertEqual(ok_sup.json()["status"], "completed")

    def test_06_mother_cross_patient_unassigned_asha_cross_portal_and_concurrency(self) -> None:
        sessions = SessionSecurityManager()
        registry = PatientAssignmentRegistry()
        auth = DevOnlyAuthAdapter(registry=registry, session_manager=sessions)
        orch = AgentOrchestrator(
            llm_provider=_SimpleMockLLM(
                lambda _req: {
                    "intent": "patient_record_enquiry",
                    "proposed_tools": [
                        {"tool_name": "get_patient_profile", "arguments": {"patient_id": "P031"}}
                    ],
                }
            ),
            data_store=_seed_store(),
        )
        app = create_agent_app(orchestrator=orch, assignment_registry=registry, auth_provider=auth)
        client = TestClient(app)

        tok_m = auth.issue_session_token(role="MOTHER", actor_id="P001")["access_token"]
        tok_a = auth.issue_session_token(role="ASHA_WORKER", actor_id="ASHA001")["access_token"]

        # Mother cross-patient P031 denied & ASHA unassigned P031 denied
        self.assertEqual(
            client.post(
                "/api/assistant/message",
                headers={"Authorization": f"Bearer {tok_m}"},
                json={"conversation_id": "cross-m", "message": "Show P031"},
            ).json()["status"],
            "denied",
        )
        self.assertEqual(
            client.post(
                "/api/assistant/message",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={"conversation_id": "cross-a", "message": "Show P031"},
            ).json()["status"],
            "denied",
        )

        # Cross-portal reuse of Mother conversation_id by ASHA denied
        client.post(
            "/api/assistant/message",
            headers={"Authorization": f"Bearer {tok_m}"},
            json={"conversation_id": "shared-portal-id", "message": "Hi"},
        )
        self.assertEqual(
            client.post(
                "/api/assistant/message",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={"conversation_id": "shared-portal-id", "message": "Peek"},
            ).json()["status"],
            "denied",
        )

        # Thread-safe concurrent token verification
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            futs = [
                pool.submit(
                    lambda h={"Authorization": f"Bearer {tok_m}"}: client.get(
                        "/api/assistant/capabilities", headers=h
                    ).status_code
                )
                for _ in range(16)
            ]
            statuses = [f.result() for f in futs]
        self.assertEqual(statuses, [200] * 16)


if __name__ == "__main__":
    unittest.main()
