# MOTHER Authentication, Session Security & Deployment Safety (`Stage 2.5`)

> **Important Honesty & Readiness Notice:**  
> Development authentication (`DevOnlyAuthAdapter` / `dev_only_hmac`) runs locally for testing and offline development. Production asymmetric token verification (`OidcJwtAuthProvider` / `oidc_jwt`) has been implemented with `PyJWT` + `cryptography` and verified against synthetic RSA keys, but **live external Identity Provider (IdP) JWKS resolution and live production IdP login are not yet integrated or verified**. Do not deploy to production until a real external OIDC/IdP tenant, live HTTPS JWKS fetcher, and persistent session/revocation store are connected and tested.

---

## 1. Architecture Overview

Authentication and identity resolution live under `agent/app/auth/` and `ml/api/auth.py`:

- `agent/app/auth/base_auth.py` — Provider-independent `AuthProvider` interface, `AuthCapabilities`, `AuthenticatedSessionContext`, `IssuedTokenPair`, `AuthConfigurationError`, and `AuthAuthenticationError`.
- `agent/app/auth/session_manager.py` — Thread-safe `SessionSecurityManager` handling session TTL enforcement, logout revocation (`jti`), single-use rotating refresh tokens (`refresh_token`) with family-wide replay/theft revocation, and actor role-version invalidation.
- `agent/app/auth/oidc_provider.py` — Fail-closed `OidcJwtAuthProvider` (`RS256` / `ES256`) validating `iss`, `aud`, `exp`, `iat`, `sub`, `jti`, and `supervisor_authorized`.
- `agent/app/auth/auth_factory.py` — `create_auth_provider_from_env()` separating `development`, `staging`, and `production`.
- `agent/app/api/auth_routes.py` — FastAPI router mounted at `/api/auth`:
  - `GET /api/auth/health`
  - `POST /api/auth/logout`
  - `POST /api/auth/refresh`
- `ml/api/auth.py` — Upgraded `DevOnlyAuthAdapter` (strictly blocked outside `MOTHER_ENV=development`), server-side `PatientAssignmentRegistry`, and `make_current_session_dependency` / `make_current_actor_dependency`.

---

## 2. Environment Separation & Fail-Closed Rules

| Environment (`MOTHER_ENV`) | Default Provider (`MOTHER_AUTH_PROVIDER`) | `MOTHER_ENABLE_DEV_AUTH` | `POST /api/ml/dev-auth/session` | Startup Behaviour if OIDC Missing |
| --- | --- | --- | --- | --- |
| `development` | `dev_only_hmac` | Optional (`true`/`false`) | Enabled when `dev_only_hmac` active | Falls back to dev HMAC adapter |
| `staging` | **Must be `oidc_jwt`** | **Prohibited (raises error)** | **Disabled (`403`)** | **Fails closed (`AuthConfigurationError`)** |
| `production` | **Must be `oidc_jwt`** | **Prohibited (raises error)** | **Disabled (`403`)** | **Fails closed (`AuthConfigurationError`)** |

Additional fail-closed validations:
1. Setting `MOTHER_ENABLE_DEV_AUTH=true` in `staging` or `production` raises `AuthConfigurationError` during startup.
2. Setting `MOTHER_AUTH_PROVIDER=dev_only_hmac` in `staging` or `production` raises `AuthConfigurationError`.
3. `oidc_jwt` rejects missing `MOTHER_OIDC_ISSUER` / `MOTHER_OIDC_AUDIENCE`, missing key material, or non-HTTPS `MOTHER_OIDC_JWKS_URL`.
4. Neither `POST /api/ml/dev-auth/session` nor `DevOnlyAuthAdapter.create_dev_session` can mint tokens when `environment != "development"`.

---

## 3. Session Security Controls

- **Short-lived Access Tokens:** Access tokens carry `sub`, `role`, `scope`, `jti` (session ID), `rv` (actor role version), `iat`, and `exp`.
- **Server-Side Revocation (`POST /api/auth/logout`):** Calling logout on the frontend (`AuthContext.logout()`) calls `assistantApiClient.logoutServerSession()` with the bearer token, marking the server-side `jti` revoked (`status=revoked`) before clearing client state. Reusing a logged-out access token returns `401`.
- **Single-Use Refresh Token Rotation (`POST /api/auth/refresh`):**
  - Refresh tokens (`mref_...`) are stored as SHA-256 hashes server-side and held **in volatile JS memory only** on the frontend (`assistantApiClient`), never written to `localStorage`, `sessionStorage`, URLs, or LLM prompts.
  - Refreshing mints a fresh access token (`jti_new`) + fresh refresh token and revokes the consumed refresh hash.
  - Replaying an already-consumed refresh token triggers family revocation across the session chain (`401`).
- **Role-Change Invalidation:** `SessionSecurityManager.bump_actor_role_version(actor_id)` immediately invalidates older `rv` tokens and active sessions for that actor.
- **Revoked Assignment Enforcement:** `PatientAssignmentRegistry` is re-queried on every request/tool call rather than trusting stale JWT claims or frontend payloads.

---

## 4. Role & Permission Boundaries

1. **Mother (`MOTHER`):** Self-only access (`actor_id` == `mother_id`). Blocked (`403` / denied) from reading another mother's records or invoking ASHA tools.
2. **ASHA Worker (`ASHA_WORKER`):** Access restricted to currently assigned patients in server-side `PatientAssignmentRegistry`. Assignment changes take effect immediately on the next request.
3. **Supervisor / Admin (`SUPERVISOR` / `ADMIN`):**
   - Never granted implicitly by logging into the ASHA portal.
   - `DevOnlyAuthAdapter` only issues supervisor scope for explicit `SUP*` / `SUPERVISOR*` dev identifiers.
   - `OidcJwtAuthProvider` requires an explicit signed `supervisor_authorized: true` claim alongside the role.
4. **Anti-Spoofing:** `POST /api/assistant/message` ignores frontend headers/body `actor_id` or `role` in favor of the verified token's `AuthenticatedSessionContext`. Any portal mismatch between token role and requested portal is rejected (`403`).

---

## 5. Secrets Hygiene, HTTPS & Cookie Guidance

- **Never expose server secrets to Vite:** All backend secrets (`MOTHER_LLM_API_KEY`, `MOTHER_ML_DEV_AUTH_SECRET`, OIDC private keys) must stay server-side without a `VITE_` prefix.
- **Production Transport & Cookies:**
  - Terminate TLS (`https://`) at your reverse proxy or ingress; reject plain HTTP JWKS URLs (`http://`) in `staging`/`production`.
  - When upgrading refresh tokens to browser cookies behind a live IdP, set `HttpOnly; Secure; SameSite=Lax` (or `Strict`) on SameSite origins with CSRF protection rather than persisting refresh tokens in `localStorage`.
- **No PII or Token Logging:** Audit logs (`AgentAuditEvent`), error responses, and LLM prompts must never record bearer tokens, refresh tokens, passwords, phone numbers, Aadhaar, or addresses.
