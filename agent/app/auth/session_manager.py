"""Thread-safe server session registry with expiry, logout revocation & refresh rotation."""

from __future__ import annotations

import hashlib
import secrets
import threading
import time
from dataclasses import dataclass, field
from typing import Callable

from agent.app.auth.base_auth import AuthAuthenticationError


@dataclass
class ServerSessionRecord:
    """Authoritative server session metadata bound to one authenticated actor."""

    session_id: str
    actor_id: str
    role: str
    role_version: int
    issued_at: int
    expires_at: int
    revoked: bool = False
    revoked_reason: str | None = None
    active_refresh_hash: str | None = None
    refresh_expires_at: int = 0
    used_refresh_hashes: set[str] = field(default_factory=set)


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class SessionSecurityManager:
    """Enforces session lifetime, logout revocation, role versioning, and refresh rotation."""

    def __init__(self, clock: Callable[[], int] | None = None) -> None:
        self._clock = clock or (lambda: int(time.time()))
        self._lock = threading.RLock()
        self._sessions: dict[str, ServerSessionRecord] = {}
        self._refresh_index: dict[str, str] = {}
        self._actor_role_versions: dict[str, int] = {}

    def current_role_version(self, actor_id: str) -> int:
        with self._lock:
            return self._actor_role_versions.get(actor_id.strip().upper(), 1)

    def bump_actor_role_version(self, actor_id: str) -> int:
        """Increment role version and revoke all existing sessions when role permissions change."""
        clean_id = actor_id.strip().upper()
        with self._lock:
            next_ver = self._actor_role_versions.get(clean_id, 1) + 1
            self._actor_role_versions[clean_id] = next_ver
            self.revoke_all_for_actor(clean_id, reason="role_changed")
            return next_ver

    def register_session(
        self,
        *,
        session_id: str,
        actor_id: str,
        role: str,
        ttl_seconds: int,
        issue_refresh_token: bool = True,
        refresh_ttl_seconds: int = 86400,
    ) -> tuple[ServerSessionRecord, str | None]:
        now = self._clock()
        clean_id = actor_id.strip().upper()
        with self._lock:
            role_ver = self._actor_role_versions.get(clean_id, 1)
            raw_refresh: str | None = None
            refresh_hash: str | None = None
            refresh_exp = 0
            if issue_refresh_token:
                raw_refresh = f"mref_{secrets.token_urlsafe(32)}"
                refresh_hash = _hash_token(raw_refresh)
                refresh_exp = now + refresh_ttl_seconds
                self._refresh_index[refresh_hash] = session_id

            rec = ServerSessionRecord(
                session_id=session_id,
                actor_id=clean_id,
                role=role,
                role_version=role_ver,
                issued_at=now,
                expires_at=now + ttl_seconds,
                active_refresh_hash=refresh_hash,
                refresh_expires_at=refresh_exp,
            )
            self._sessions[session_id] = rec
            return rec, raw_refresh

    def validate_session(
        self,
        *,
        session_id: str,
        expected_actor_id: str,
        expected_role: str,
        token_role_version: int | None = None,
    ) -> ServerSessionRecord:
        now = self._clock()
        clean_actor = expected_actor_id.strip().upper()
        with self._lock:
            rec = self._sessions.get(session_id)
            if rec is None:
                raise AuthAuthenticationError(
                    "Session not found or has been terminated."
                )
            if rec.revoked:
                raise AuthAuthenticationError(
                    "Session has been revoked (logged out or invalidated)."
                )
            if now > rec.expires_at:
                raise AuthAuthenticationError("Session has expired.")
            if rec.actor_id != clean_actor or rec.role != expected_role:
                raise AuthAuthenticationError(
                    "Session identity mismatch."
                )
            live_ver = self._actor_role_versions.get(clean_actor, 1)
            if rec.role_version != live_ver or (
                token_role_version is not None and token_role_version != live_ver
            ):
                raise AuthAuthenticationError(
                    "Session invalidated because actor role or permissions changed."
                )
            return rec

    def revoke_session(
        self,
        session_id: str,
        *,
        actor_id: str | None = None,
        reason: str = "logout",
    ) -> bool:
        with self._lock:
            rec = self._sessions.get(session_id)
            if rec is None:
                return False
            if actor_id and rec.actor_id != actor_id.strip().upper():
                raise AuthAuthenticationError(
                    "Cannot revoke a session belonging to another user.",
                    status_code=403,
                )
            rec.revoked = True
            rec.revoked_reason = reason
            rec.active_refresh_hash = None
            return True

    def revoke_all_for_actor(self, actor_id: str, *, reason: str = "revoked") -> int:
        clean_actor = actor_id.strip().upper()
        count = 0
        with self._lock:
            for rec in self._sessions.values():
                if rec.actor_id == clean_actor and not rec.revoked:
                    rec.revoked = True
                    rec.revoked_reason = reason
                    rec.active_refresh_hash = None
                    count += 1
        return count

    def rotate_refresh_token(
        self,
        raw_refresh_token: str,
        *,
        new_access_ttl_seconds: int,
        refresh_ttl_seconds: int = 86400,
    ) -> tuple[ServerSessionRecord, str]:
        """Single-use refresh rotation with automatic theft/replay revocation."""
        if not raw_refresh_token or not raw_refresh_token.strip():
            raise AuthAuthenticationError("Missing refresh token.")
        token_hash = _hash_token(raw_refresh_token.strip())
        now = self._clock()
        with self._lock:
            sid = self._refresh_index.get(token_hash)
            if sid is None or sid not in self._sessions:
                raise AuthAuthenticationError("Invalid or unknown refresh token.")

            rec = self._sessions[sid]
            # Replay detection: if a previously rotated refresh token is presented again, revoke family!
            if token_hash in rec.used_refresh_hashes:
                rec.revoked = True
                rec.revoked_reason = "refresh_token_reuse_detected"
                rec.active_refresh_hash = None
                raise AuthAuthenticationError(
                    "Refresh token reuse detected; session revoked for security."
                )

            if rec.revoked or rec.active_refresh_hash != token_hash:
                raise AuthAuthenticationError("Refresh token has been revoked.")

            if now > rec.refresh_expires_at:
                rec.revoked = True
                rec.revoked_reason = "refresh_expired"
                raise AuthAuthenticationError("Refresh token has expired.")

            live_ver = self._actor_role_versions.get(rec.actor_id, 1)
            if rec.role_version != live_ver:
                rec.revoked = True
                rec.revoked_reason = "role_changed"
                raise AuthAuthenticationError(
                    "Refresh denied because actor role permissions changed."
                )

            # Rotate to new single-use refresh token
            rec.used_refresh_hashes.add(token_hash)
            new_raw_refresh = f"mref_{secrets.token_urlsafe(32)}"
            new_hash = _hash_token(new_raw_refresh)
            self._refresh_index[new_hash] = rec.session_id
            rec.active_refresh_hash = new_hash
            rec.expires_at = now + new_access_ttl_seconds
            rec.refresh_expires_at = now + refresh_ttl_seconds
            return rec, new_raw_refresh
