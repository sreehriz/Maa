"""Server-side patient assignment registry and development-only auth adapter.

SECURITY BOUNDARY NOTICE:
The existing Mother frontend uses `MockAuthService` (`src/services/authService.ts`),
which has no server-side password store or OTP gateway. Therefore, Phase 5B uses a
clearly marked development-only HMAC token adapter (`POST /api/ml/dev-auth/session`)
coupled with authoritative **server-side** ASHA-patient assignment lookup.
Browser-supplied `assigned_patient_ids` lists are strictly rejected/ignored.
"""

from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import json
import re
import time
from pathlib import Path
from typing import Any

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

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


class DevOnlyAuthAdapter:
    """Issues and verifies HMAC-SHA256 development tokens for existing frontend sessions."""

    def __init__(
        self,
        registry: PatientAssignmentRegistry,
        secret: str = DEV_AUTH_SECRET,
        ttl_seconds: int = DEV_AUTH_TOKEN_TTL_SECONDS,
    ) -> None:
        self.registry = registry
        self.secret = secret
        self.ttl_seconds = ttl_seconds

    def issue_session_token(
        self,
        *,
        role: ActorRole,
        actor_id: str,
    ) -> dict[str, Any]:
        """Mint a signed dev token after validating actor identity shape against registry."""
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
            # SUPERVISOR / ADMIN reserved roles
            resolved_id = clean_id.upper()

        now = int(time.time())
        exp = now + self.ttl_seconds
        claims = {
            "role": role,
            "actor_id": resolved_id,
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

        return {
            "access_token": f"{payload_b64}.{sig_b64}",
            "token_type": "bearer",
            "expires_in_seconds": self.ttl_seconds,
            "role": role,
            "actor_id": resolved_id,
            "server_assigned_patient_count": assigned_count,
            "dev_only_auth_adapter": True,
            "security_notice": (
                "Development-only auth adapter bridged to frontend MockAuthService. "
                "Replace with verified server credentials before production."
            ),
        }

    def resolve_actor_from_token(self, token: str) -> AccessActorContext:
        """Verify HMAC signature and expiry, then resolve server-side assignments."""
        try:
            payload_b64, sig_b64 = token.split(".", 1)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed bearer token.",
            ) from exc

        expected_sig = _sign_bytes(payload_b64, self.secret)
        if not hmac.compare_digest(sig_b64, expected_sig):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid bearer token signature.",
            )

        try:
            claims = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Corrupted bearer token payload.",
            ) from exc

        exp = int(claims.get("exp", 0))
        if int(time.time()) > exp:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Bearer token has expired.",
            )

        role = claims.get("role")
        actor_id = str(claims.get("actor_id") or "").strip()
        if role not in ("MOTHER", "ASHA_WORKER", "SUPERVISOR", "ADMIN") or not actor_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token claims are invalid.",
            )

        assigned_patients: tuple[str, ...] = ()
        if role == "ASHA_WORKER":
            assigned_patients = self.registry.get_assigned_patients(actor_id)

        return AccessActorContext(
            role=role,
            actor_id=actor_id,
            assigned_patient_ids=assigned_patients,
        )


def make_current_actor_dependency(auth_adapter: DevOnlyAuthAdapter):
    """Build a FastAPI dependency that strictly verifies Authorization: Bearer tokens."""

    def _get_current_actor(
        credentials: HTTPAuthorizationCredentials | None = Depends(_BEARER_SCHEME),
    ) -> AccessActorContext:
        if credentials is None or credentials.scheme.lower() != "bearer":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing bearer authentication token.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return auth_adapter.resolve_actor_from_token(credentials.credentials)

    return _get_current_actor
