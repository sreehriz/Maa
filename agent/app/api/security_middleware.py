"""Shared HTTP security headers, sliding-window rate limiting & CORS helpers (Stage 4.5)."""

from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Callable

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse


@dataclass(frozen=True)
class RateLimitRule:
    max_requests: int = 180
    window_seconds: int = 60


class SlidingWindowRateLimiter:
    """Thread-safe per-client sliding-window limiter for API hardening."""

    def __init__(
        self,
        *,
        default_rule: RateLimitRule | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._rule = default_rule or RateLimitRule(
            max_requests=int(os.environ.get("MOTHER_RATE_LIMIT_MAX", "180")),
            window_seconds=int(os.environ.get("MOTHER_RATE_LIMIT_WINDOW_SECONDS", "60")),
        )
        self._clock = clock or time.monotonic
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def check_and_record(self, key: str, *, rule: RateLimitRule | None = None) -> tuple[bool, int]:
        active = rule or self._rule
        if active.max_requests <= 0:
            return True, 0
        now = self._clock()
        cutoff = now - active.window_seconds
        with self._lock:
            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= active.max_requests:
                retry_after = max(1, int(q[0] + active.window_seconds - now) + 1)
                return False, retry_after
            q.append(now)
            return True, 0


def resolve_allowed_cors_origins(
    *,
    environment: str | None = None,
    dev_defaults: tuple[str, ...] = (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ),
) -> list[str]:
    """Resolve explicit CORS origins; disallow wildcard '*' in staging/production."""
    env_name = (environment or os.environ.get("MOTHER_ENV", "development")).strip().lower()
    raw = os.environ.get("MOTHER_ALLOWED_ORIGINS", "").strip()
    if raw:
        origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
        if env_name in ("production", "staging") and any(
            o == "*" or o.startswith("http://") for o in origins
        ):
            raise ValueError(
                "Staging/production CORS requires explicit https:// origins (no '*' or plain HTTP)."
            )
        return origins
    if env_name in ("production", "staging"):
        return []
    return list(dev_defaults)


def install_api_security(
    app: FastAPI,
    *,
    rate_limiter: SlidingWindowRateLimiter | None = None,
    environment: str | None = None,
    include_cors: bool = True,
) -> SlidingWindowRateLimiter:
    """Attach security headers, rate limiting, strict CORS, and sanitized 500 handler."""
    env_name = (environment or os.environ.get("MOTHER_ENV", "development")).strip().lower()
    limiter = rate_limiter or SlidingWindowRateLimiter()

    if include_cors:
        origins = resolve_allowed_cors_origins(environment=env_name)
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_credentials=False,
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type"],
        )

    @app.middleware("http")
    async def security_headers_and_rate_limit(request: Request, call_next):
        client_host = request.client.host if request.client else "unknown"
        bucket_name = "auth" if "/auth/" in request.url.path or "/dev-auth/" in request.url.path else "api"
        allowed, retry_after = limiter.check_and_record(f"{client_host}:{bucket_name}")
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please wait briefly before retrying."},
                headers={"Retry-After": str(retry_after), "Cache-Control": "no-store"},
            )

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Cache-Control", "no-store")
        response.headers.setdefault("Pragma", "no-cache")
        response.headers.setdefault(
            "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
        )
        if env_name in ("production", "staging") or request.headers.get("x-forwarded-proto") == "https":
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        return response

    @app.exception_handler(Exception)
    async def sanitized_unhandled_exception_handler(_request: Request, _exc: Exception):
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error. Please retry later."},
            headers={"Cache-Control": "no-store"},
        )

    return limiter
