"""Server-side patient assignment registry, session security bridge, and dev-only auth adapter.

SECURITY BOUNDARY NOTICE:
`DevOnlyAuthAdapter` is strictly restricted to development mode (`MOTHER_ENV=development`).
Production/staging deployments MUST use `OidcJwtAuthProvider` via `create_auth_provider_from_env()`
and never expose development token minting endpoints.
"""

from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import json
import re
import time
import uuid
from pathlib import Path
from typing import Any, Callable

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from agent.app.auth.base_auth import (
    AuthAuthenticationError,
    AuthCapabilities,
    AuthEnvironment,
    AuthenticatedSessionContext,
    AuthProvider,
    IssuedTokenPair,
)
from agent.app.auth.session_manager import SessionSecurityManager
from ml.api.config import (
    DEFAULT_ASHA_WORKER_COUNT,
    DEV_AUTH_SECRET,
    DEV_AUTH_TOKEN_TTL_SECONDS,
    MATERNAL_DATASET_PATH,
)
from ml.integration.schemas.common_types import AccessActorContext, ActorRole

_BEARER_SCHEME = HTTPBearer(auto_error=False)
_PATIENT_ID_RE = re.compile(r"^P\d{3,}$", re.IGNORECASE)
_ASHA_ID_RE = re.compile(r"^ASHA\d{3}$", re.IGNORECASE)
_MOTHER_MOCK_RE = re.compile(r"^(P\d{3,}|mother-mock-\d{4})$", re.IGNORECASE)
_SUPERVISOR_ID_RE = re.compile(r"^(SUP|SUPERVISOR|ADMIN)\d{0,4}$", re.IGNORECASE)

_DEFAULT_SESSION_MANAGER = SessionSecurityManager()


def get_default_session_manager() -> SessionSecurityManager:
    """Return process-wide thread-safe SessionSecurityManager singleton."""
    return _DEFAULT_SESSION_MANAGER


class PatientAssignmentRegistry:
    """Authoritative server-side patient-to-ASHA assignment map from maternal_dataset.csv."""

    def __init__(
        self,
        dataset_path: Path = MATERNAL_DATASET_PATH,
        worker_count: int = DEFAULT_ASHA_WORKER_COUNT,
    ) -> None:
        self._worker_to_patients: dict[str, tuple[str, ...]] = {}
        self._patient_ids: set[str] = set()
        self._load_assignments(dataset_path, worker_count)

    def _load_assignments(self, dataset_path: Path, worker_count: int) -> None:
        if not dataset_path.exists():
            return

        patient_ids: list[str] = []
        with dataset_path.open("r", encoding="utf-8", newline="") as handle:
            reader = csv.DictReader(handle)
            for row in reader:
                pid = str(row.get("patient_id") or "").strip().upper()
                if pid and pid not in self._patient_ids:
                    self._patient_ids.add(pid)
                    patient_ids.append(pid)

        worker_ids = [f"ASHA{i:03d}" for i in range(1, max(1, worker_count) + 1)]
        total = len(patient_ids)
        k = len(worker_ids)
        base_count = total // k
        remainder = total % k

        cursor = 0
        for idx, wid in enumerate(worker_ids):
            chunk_size = base_count + (1 if idx < remainder else 0)
            slice_pids = tuple(patient_ids[cursor : cursor + chunk_size])
            self._worker_to_patients[wid] = slice_pids
            cursor += chunk_size

    def is_registered_asha(self, worker_id: str) -> bool:
        """Return True if the ASHA worker ID exists in the server registry."""
        return worker_id.strip().upper() in self._worker_to_patients

    def get_assigned_patients(self, worker_id: str) -> tuple[str, ...]:
        """Return server-authoritative assigned patient IDs for a worker."""
        return self._worker_to_patients.get(worker_id.strip().upper(), ())

    def set_assigned_patients(self, worker_id: str, patient_ids: tuple[str, ...]) -> None:
        """Update server assignment map dynamically cleanly (for revocation tests/sync)."""
        self._worker_to_patients[worker_id.strip().upper()] = tuple(
            p.strip().upper() for p in patient_ids
        )

    def get_owner_asha(self, patient_id: str) -> str | None:
        """Return the owning ASHA worker ID for patient_id if assigned in registry."""
        clean_pid = patient_id.strip().upper()
        for wid, pids in self._worker_to_patients.items():
            if clean_pid in pids:
                return wid
        return None

    def assign_patient(self, worker_id: str, patient_id: str) -> None:
        """Assign patient_id cleanly to worker_id while removing stale worker mappings."""
        clean_wid = worker_id.strip().upper()
        clean_pid = patient_id.strip().upper()
        if not clean_wid or not clean_pid:
            return
        for existing_wid, pids in list(self._worker_to_patients.items()):
            if existing_wid != clean_wid and clean_pid in pids:
                self._worker_to_patients[existing_wid] = tuple(
                    p for p in pids if p != clean_pid
                )
        current = list(self._worker_to_patients.get(clean_wid, ()))
        if clean_pid not in current:
            current.append(clean_pid)
        self._worker_to_patients[clean_wid] = tuple(current)
        self._patient_ids.add(clean_pid)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(token_part: str) -> bytes:
    padding = "=" * (-len(token_part) % 4)
    return base64.urlsafe_b64decode((token_part + padding).encode("ascii"))


def _sign_bytes(payload_b64: str, secret: str) -> str:
    sig = hmac.new(
        secret.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return _b64url_encode(sig)


class DevOnlyAuthAdapter(AuthProvider):
    """Issues and verifies development-only HMAC-SHA256 tokens with server session revocation."""

    def __init__(
        self,
        registry: PatientAssignmentRegistry,
        secret: str = DEV_AUTH_SECRET,
        ttl_seconds: int = DEV_AUTH_TOKEN_TTL_SECONDS,
        session_manager: SessionSecurityManager | None = None,
        environment: AuthEnvironment = "development",
        clock: Callable[[], int] | None = None,
    ) -> None:
        self.registry = registry
        self.secret = secret
        self.ttl_seconds = ttl_seconds
        self.session_manager = session_manager or get_default_session_manager()
        self._environment = environment
        self._clock = clock or (lambda: int(time.time()))

    def capabilities(self) -> AuthCapabilities:
        return AuthCapabilities(
            provider_name="dev_only_hmac",
            environment=self._environment,
            configured=True,
            is_production_provider=False,
            production_idp_integrated=False,
            dev_session_endpoint_enabled=(self._environment == "development"),
            supports_refresh_tokens=True,
        )

    def allows_dev_session_endpoint(self) -> bool:
        return self._environment == "development"

    def _mint_for_actor(
        self,
        *,
        role: ActorRole,
        resolved_id: str,
        session_id: str,
        role_version: int,
        refresh_token: str | None,
        refresh_ttl_seconds: int,
    ) -> IssuedTokenPair:
        now = self._clock()
        exp = now + self.ttl_seconds
        claims = {
            "role": role,
            "actor_id": resolved_id,
            "jti": session_id,
            "rv": role_version,
            "iat": now,
            "exp": exp,
            "dev_only": True,
        }
        payload_b64 = _b64url_encode(
            json.dumps(claims, separators=(",", ":"), sort_keys=True).encode("utf-8")
        )
        sig_b64 = _sign_bytes(payload_b64, self.secret)
        assigned_count = (
            len(self.registry.get_assigned_patients(resolved_id))
            if role == "ASHA_WORKER"
            else 0
        )
        return IssuedTokenPair(
            access_token=f"{payload_b64}.{sig_b64}",
            token_type="bearer",
            expires_in_seconds=self.ttl_seconds,
            session_id=session_id,
            role=role,
            actor_id=resolved_id,
            refresh_token=refresh_token,
            refresh_expires_in_seconds=refresh_ttl_seconds if refresh_token else None,
            auth_provider="dev_only_hmac",
            dev_only_auth_adapter=True,
            server_assigned_patient_count=assigned_count,
            security_notice=(
                "Development-only auth adapter bridged to frontend MockAuthService. "
                "Disabled automatically in staging/production; replace with verified OIDC/IdP before production."
            ),
        )

    def issue_session_token(
        self,
        *,
        role: ActorRole,
        actor_id: str,
    ) -> dict[str, Any]:
        """Mint a signed dev token + stateful session record after validating actor identity."""
        if not self.allows_dev_session_endpoint():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Development session endpoint is disabled outside development environment.",
            )

        clean_id = actor_id.strip()
        if not clean_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Actor identifier is required.",
            )

        if role == "ASHA_WORKER":
            normalized_id = clean_id.upper()
            if not _ASHA_ID_RE.match(normalized_id) or not self.registry.is_registered_asha(normalized_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Unrecognized ASHA worker identifier in server directory.",
                )
            resolved_id = normalized_id
        elif role == "MOTHER":
            if not _MOTHER_MOCK_RE.match(clean_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Unsupported Mother session identifier format.",
                )
            resolved_id = (
                clean_id.upper() if _PATIENT_ID_RE.match(clean_id) else clean_id
            )
        else:
            normalized_sup = clean_id.upper()
            if not _SUPERVISOR_ID_RE.match(normalized_sup):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Unrecognized Supervisor identifier; supervisor access requires explicit authorization.",
                )
            resolved_id = normalized_sup

        session_id = f"sess-{uuid.uuid4().hex[:12]}"
        refresh_ttl = 86400
        rec, refresh_token = self.session_manager.register_session(
            session_id=session_id,
            actor_id=resolved_id,
            role=role,
            ttl_seconds=self.ttl_seconds,
            issue_refresh_token=True,
            refresh_ttl_seconds=refresh_ttl,
        )
        pair = self._mint_for_actor(
            role=role,
            resolved_id=resolved_id,
            session_id=session_id,
            role_version=rec.role_version,
            refresh_token=refresh_token,
            refresh_ttl_seconds=refresh_ttl,
        )
        return {
            "access_token": pair.access_token,
            "token_type": pair.token_type,
            "expires_in_seconds": pair.expires_in_seconds,
            "refresh_token": pair.refresh_token,
            "refresh_expires_in_seconds": pair.refresh_expires_in_seconds,
            "session_id": pair.session_id,
            "role": pair.role,
            "actor_id": pair.actor_id,
            "server_assigned_patient_count": pair.server_assigned_patient_count,
            "auth_provider": pair.auth_provider,
            "dev_only_auth_adapter": pair.dev_only_auth_adapter,
            "security_notice": pair.security_notice,
        }

    def verify_access_token(self, token: str) -> AuthenticatedSessionContext:
        """Verify HMAC signature, expiry, server revocation, and live assignments."""
        try:
            payload_b64, sig_b64 = token.split(".", 1)
        except ValueError as exc:
            raise AuthAuthenticationError("Malformed bearer token.") from exc

        expected_sig = _sign_bytes(payload_b64, self.secret)
        if not hmac.compare_digest(sig_b64, expected_sig):
            raise AuthAuthenticationError("Invalid bearer token signature.")

        try:
            claims = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        except Exception as exc:
            raise AuthAuthenticationError("Corrupted bearer token payload.") from exc

        now = self._clock()
        exp = int(claims.get("exp", 0))
        iat = int(claims.get("iat", 0))
        if now > exp:
            raise AuthAuthenticationError("Bearer token has expired.")

        role = claims.get("role")
        actor_id = str(claims.get("actor_id") or "").strip()
        session_id = str(claims.get("jti") or "").strip()
        if role not in ("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN") or not actor_id or not session_id:
            raise AuthAuthenticationError("Token claims are invalid or missing session identifier.")

        token_rv = claims.get("rv")
        parsed_rv = int(token_rv) if token_rv is not None else None
        rec = self.session_manager.validate_session(
            session_id=session_id,
            expected_actor_id=actor_id,
            expected_role=role,
            token_role_version=parsed_rv,
        )

        assigned_patients: tuple[str, ...] = ()
        if role == "ASHA_WORKER":
            assigned_patients = self.registry.get_assigned_patients(actor_id)

        explicit_sup = (
            role in ("SUPERVISOR", "ADMIN")
            and bool(_SUPERVISOR_ID_RE.match(actor_id.upper()))
        )

        return AuthenticatedSessionContext(
            actor=AccessActorContext(
                role=role,
                actor_id=actor_id,
                assigned_patient_ids=assigned_patients,
            ),
            session_id=session_id,
            auth_method="dev_only_hmac",
            issued_at=iat,
            expires_at=exp,
            supervisor_explicitly_authorized=explicit_sup,
            role_version=rec.role_version,
        )

    def resolve_actor_from_token(self, token: str) -> AccessActorContext:
        """Backward-compatible actor resolver converting auth errors to HTTPException."""
        try:
            return self.verify_access_token(token).actor
        except AuthAuthenticationError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=str(exc),
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

    def revoke_session(self, session_id: str, actor_id: str | None = None) -> bool:
        return self.session_manager.revoke_session(
            session_id, actor_id=actor_id, reason="logout"
        )

    def revoke_all_actor_sessions(self, actor_id: str) -> int:
        return self.session_manager.revoke_all_for_actor(
            actor_id, reason="actor_revoked"
        )

    def refresh_session(self, refresh_token: str) -> IssuedTokenPair:
        rec, new_refresh = self.session_manager.rotate_refresh_token(
            refresh_token,
            new_access_ttl_seconds=self.ttl_seconds,
            refresh_ttl_seconds=86400,
        )
        return self._mint_for_actor(
            role=rec.role,  # type: ignore[arg-type]
            resolved_id=rec.actor_id,
            session_id=rec.session_id,
            role_version=rec.role_version,
            refresh_token=new_refresh,
            refresh_ttl_seconds=86400,
        )


def make_current_session_dependency(auth_provider: AuthProvider):
    """Build a FastAPI dependency verifying Bearer tokens and returning full session context."""

    def _get_current_session(
        credentials: HTTPAuthorizationCredentials | None = Depends(_BEARER_SCHEME),
    ) -> AuthenticatedSessionContext:
        if credentials is None or credentials.scheme.lower() != "bearer":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing bearer authentication token.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        try:
            return auth_provider.verify_access_token(credentials.credentials)
        except AuthAuthenticationError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=str(exc),
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

    return _get_current_session


def make_current_actor_dependency(auth_provider: AuthProvider):
    """Build a FastAPI dependency returning strictly server-verified AccessActorContext."""
    get_session = make_current_session_dependency(auth_provider)

    def _get_current_actor(
        session_ctx: AuthenticatedSessionContext = Depends(get_session),
    ) -> AccessActorContext:
        return session_ctx.actor

    return _get_current_actor
