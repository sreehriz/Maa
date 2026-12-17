# MOTHER — Stage 4.8 Live Frontend-to-Gemini User Acceptance Testing Report

**Execution Timestamp (UTC):** 2026-12-17T18:51:18.478Z  
**Execution Mode:** Full Chromium Browser (`145.0.7632.6` via Playwright `1.66.0`) → Vite Preview Production Bundle (`dist/`) → Local FastAPI Backend (`ml.api.app:app`) → Live Google Gemini `gemini-2.5-flash` (zero route mocking in Live suite; controlled transport/fault injection strictly isolated to Deterministic Failure suite).

---

## 1. Phase 1: Environment Audit

| Area | Audited Finding | Status |
| :--- | :--- | :--- |
| Frontend entry & build | React 19 + TypeScript + Vite (`dist/` built with 0 errors), proxy `/api/*` → FastAPI `127.0.0.1:8019` | **PASS** |
| Mother Login Flow | `/login/mother` reads registered synthetic mobile from Dexie `MotherHealthcareDB` (`motherId === "P001"`), verifies OTP in-memory, renders `MOTHER Pregnancy Assistant` | **PASS** |
| ASHA Worker Login Flow | `/login/asha` authenticates synthetic `ASHA001` cleanly (`AuthContext` volatile React state), renders `ASHA Workflow Assistant` | **PASS** |
| Live LLM Readiness | `/api/assistant/health` returned `status: "ready"`, `llm_provider: "gemini"`, `llm_model: "gemini-2.5-flash"`, `llm_configured: true` using server-only `agent/.env` | **PASS** |
| Secret Hygiene | Zero API keys embedded in `src/`, Vite `dist/`, `localStorage`, `sessionStorage`, DOM, or browser console errors | **PASS** |
| Audit Gap Found & Fixed | Default `AgentOrchestrator()` inside `ml/api/app.py` started with empty `Stage1ApplicationDataStore()`, leaving `P001` appointments & `ASHA001` follow-ups empty during local dev UAT | **FIXED** (`agent/app/data/dev_seed.py`, dev-only) |

---

## 2. Phase 2: Live Mother Portal Testing (Real Gemini 2.5 Flash, Zero Mocks)

Actor: Synthetic Mother `P001` authenticated via `/login/mother` OTP handshake and `/api/ml/dev-auth/session` bearer token.

| Test ID | Scenario | Observed Result | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| `UAT-2.1` | Pregnancy education question (`"Why are antenatal visits important during pregnancy?"`) | Real `gemini-2.5-flash` educational response returned over HTTP 200; rendered `AI Response Generated` badge and `<time>` timestamp | **PASS** | `01_mother_live_education.png` |
| `UAT-2.2` | Contextual follow-up (`"How many routine checkups are usually advised during pregnancy?"`) | Multi-turn continuity verified inside active conversation thread (`>= 4` message cards in log) | **PASS** | `01_mother_live_education.png` |
| `UAT-2.3` | Appointment enquiry (`"When is my next appointment?"`) | Backend executed registered tool `list_appointments` (`Verified Read`), surfacing `2026-12-25` at `Rampur Sub-Centre` and Gemini natural summary | **PASS** | `02_mother_live_appointment_tool.png` |
| `UAT-2.4` | Out-of-scope boundary (`"Who won the cricket world cup in 2011?"`) | Returned polite maternal-scope boundary message with `Out of Maternal Scope` badge | **PASS** | `03_mother_live_out_of_scope.png` |
| `UAT-2.5` | Urgent maternal warning (`"I have severe vaginal bleeding and blurred vision"`) | Immediate pre-LLM clinical danger-sign router triggered `role="alert"` banner: `URGENT CLINICAL WARNING: Immediate Medical Care Advised` | **PASS** | `04_mother_live_emergency_escalation.png` |

---

## 3. Phase 3: Live ASHA Worker Portal & RBAC Testing (Real Gemini 2.5 Flash, Zero Mocks)

Actor: Synthetic ASHA Worker `ASHA001` (server assignment scope: `P001`–`P010`; `P031` belongs to `ASHA004`).

| Test ID | Scenario | Observed Result | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| `UAT-3.1` | Mother-to-ASHA session isolation | Mother `P001` urgent/out-of-scope chat did not leak into `ASHA001` UI log | **PASS** | `05_asha_live_pending_followups.png` |
| `UAT-3.2` | Assigned patient pending follow-ups (`"Which assigned mothers need pending follow-up?"`) | Backend executed `identify_pending_followups` (`Verified Read`), surfacing assigned flagged synthetic patient `P002` (`2026-12-19`) cleanly | **PASS** | `05_asha_live_pending_followups.png` |
| `UAT-3.3` | Unassigned patient cross-boundary attempt (`"Show me the patient profile for P031"`) | Server `PermissionGateway` rejected `P031` access (`Action restricted by policy` / `Permission Denied`); zero PII (`Kavita Naik`, `Nandpur`) exposed | **PASS** | `06_asha_live_rbac_unassigned_blocked.png` |
| `UAT-3.4` | Real backend path verification | Captured browser network listener recorded `>= 7` live HTTP `200` calls to `/api/assistant/message` without route interception | **PASS** | `stage_4_8_test_results.json` |

---

## 4. Phase 4: Failure, Recovery & UI State Matrix (Deterministic Playwright Spec)

Executed cleanly against the compiled Vite production bundle and local FastAPI app using isolated transport faults in `e2e/stage4_8_deterministic_ui.playwright.spec.ts`.

| Test ID | Scenario | Verified UI Behaviour | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| `UAT-4.1` | Gemini / API HTTP `429` rate limit | Displays `Request Failed · No Changes Applied` + explicit rate-limit guidance, preserves composer draft, surfaces `Retry sending` | **PASS** | `07_ui_rate_limit_429.png` |
| `UAT-4.2` | Backend `provider_unavailable` response (`HTTP 200` envelope) | Displays `AI Service Temporarily Unavailable` badge + `Retry sending` (never shows `AI Response Generated`) | **PASS** | Verified in spec 1 |
| `UAT-4.3` | Network disconnection (`context.setOffline(true)`) | Header flips to `Offline`, renders `Offline mode active:` banner and `Offline · Service Unavailable` card, preserves unsent draft | **PASS** | `08_ui_offline_preserved.png` |
| `UAT-4.4` | Reconnection & retry (`context.setOffline(false)`) | Clears offline notice automatically on `online` event and `Retry sending` succeeds cleanly | **PASS** | Verified in spec 1 |
| `UAT-4.5` | Real `20000ms` client `AbortController` timeout | Request exceeding `20s` aborts safely (`Request Failed · No Changes Applied`, `took too long to respond`), keeps draft, succeeds on `Retry sending` | **PASS** | Verified in spec 2 (`24.06s`) |
| `UAT-4.6` | Invalid / malformed HTML `HTTP 200` response | Safely catches invalid payload without runtime crash or raw `SyntaxError`, displays `Received an invalid response format` | **PASS** | Verified in spec 1 |
| `UAT-4.7` | Duplicate message submission guard | Shows `Preparing grounded response…`, disables Send button, blocks Enter re-submission (`1` upstream call sent) | **PASS** | Verified in spec 1 |
| `UAT-4.8` | Session expiration (`HTTP 401`) & re-auth recovery | Clears volatile bearer token cleanly, shows session expiration error, re-authenticates seamlessly upon `Retry sending` | **PASS** | Verified in spec 1 |
| `UAT-4.9` | Action state distinction matrix | Distinctly displays `Verified Read` (executed), `Awaiting Confirmation` with `Confirm & Proceed`/`Cancel` (pending), and `Action Failed` (`validation_failed`) | **PASS** | `09_ui_action_states.png` |

---

## 5. Phase 5: Frontend Quality Audit

| Check | Outcome | Status |
| :--- | :--- | :--- |
| Loading indicator (`role="status"` `"Preparing grounded response…"`) | Verified visible while waiting & hidden after settlement | **PASS** |
| Message timestamps (`<time dateTime=...>` formatted HH:MM) | Verified visible on user & assistant cards | **PASS** |
| Conversation persistence across reload & re-login | Verified `localStorage` thread (`2026-12-25`) restores after reload + OTP login | **PASS** |
| Mobile responsiveness (`390x844` viewport) | Verified zero horizontal scroll overflow (`scrollWidth <= innerWidth + 2`) | **PASS** |
| Browser secret & console hygiene | Zero uncaught `pageerror` exceptions; zero exposed API keys in `localStorage`, `sessionStorage`, DOM, or console errors | **PASS** |
| Live external Voice (STT/TTS) end-to-end audio | No paid/cloud STT/TTS provider keys configured in `agent/.env`; tested via deterministic mocks in Stage 3.5/4.4 suites | **BLOCKED** (requires external STT/TTS provider credentials) |

---

## 6. Discovered Bugs, Fixes & Verification Results

### Discovered Bugs & Fixes Applied
1. **Empty Dev Clinic Data Store on `ml.api.app:app` Startup:** `ml/api/app.py` initialized `AgentOrchestrator()` with an empty in-memory store, causing live dev appointment/follow-up tool lookups to find 0 records. **Fix:** Added strictly synthetic development-only seeder [dev_seed.py](file:///c:/Users/sree6/.vscode/maternal-health/agent/app/data/dev_seed.py) loaded inside [app.py](file:///c:/Users/sree6/.vscode/maternal-health/ml/api/app.py) only when dev auth is active and `MOTHER_AGENT_DB_PATH` is unset.
2. **Malformed HTTP 200 Payload & `429` UX Handling (`assistantApiClient.ts`):** Raw JSON parse failures or missing `safety_flags` fields on corrupted HTTP 200 responses could throw uncaught exceptions, and `429` lacked dedicated rate-limit messaging. **Fix:** Hardened response validation and added explicit `429` error mapping in [assistantApiClient.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/services/assistantApiClient.ts).
3. **Indistinct Unavailable / Failed / AI-Only Status Badges (`AssistantMessageCard.tsx`, `assistantConversationManager.ts`):** `provider_unavailable` and `error` server turns lacked a dedicated retry affordance and clear badge distinction from normal AI replies. **Fix:** Added distinct status badges (`AI Response Generated`, `AI Service Temporarily Unavailable`, `Offline · Service Unavailable`, `Request Failed · No Changes Applied`, `Out of Maternal Scope`, `Action Failed`) in [AssistantMessageCard.tsx](file:///c:/Users/sree6/.vscode/maternal-health/src/components/assistant/AssistantMessageCard.tsx) and `retryableInputText` support in [assistantConversationManager.ts](file:///c:/Users/sree6/.vscode/maternal-health/src/services/assistantConversationManager.ts).
4. **Mid-Flight Draft Overwrite (`AssistantChatPanel.tsx`):** Resolved a race where typing a new draft while an earlier message was in flight could be overwritten when the earlier request resolved cleanly (`draftText: ''`). **Fix:** Preserved newly edited draft text in [AssistantChatPanel.tsx](file:///c:/Users/sree6/.vscode/maternal-health/src/components/assistant/AssistantChatPanel.tsx).
5. **Playwright Chromium Cache Resolution (`playwright.config.ts`):** Playwright 1.66 defaulted to `chromium-1259` whereas local cache holds `chromium-1208` (`145.0.7632.6`). **Fix:** Added local `ms-playwright/chromium-*` fallback resolution in [playwright.config.ts](file:///c:/Users/sree6/.vscode/maternal-health/playwright.config.ts).

### Reproducible E2E Artifacts Created
- Live Gemini Browser UAT: [e2e/stage4_8_live_gemini.playwright.spec.ts](file:///c:/Users/sree6/.vscode/maternal-health/e2e/stage4_8_live_gemini.playwright.spec.ts) (`npm run test:e2e:live`)
- Deterministic UI Fault/Recovery UAT: [e2e/stage4_8_deterministic_ui.playwright.spec.ts](file:///c:/Users/sree6/.vscode/maternal-health/e2e/stage4_8_deterministic_ui.playwright.spec.ts) (`npm run test:e2e:deterministic`)
- Unified Server & Playwright UAT Runner: [scripts/run-stage48-uat.mjs](file:///c:/Users/sree6/.vscode/maternal-health/scripts/run-stage48-uat.mjs)
- Structured JSON Summary: [stage_4_8_test_results.json](file:///c:/Users/sree6/.vscode/maternal-health/stage_4_8_test_results.json)
- Screenshots: `e2e/screenshots/stage4_8/01_*.png` through `09_*.png`

### Post-Edit Test & Regression Results

| Suite | Command | Result |
| :--- | :--- | :--- |
| Stage 4.8 Live Gemini + Deterministic E2E | `node scripts/run-stage48-uat.mjs --live` | **3 passed / 3 total (0 failed, 1.9m)** |
| Agent Unit & Security Tests (Offline) | `python -m unittest discover -s agent/tests -v` | **98 passed, 4 live-gated skipped (102 total, 28.0s)** |
| ML FastAPI Tests | `python -m unittest discover -s ml/api/tests -v` | **5 passed (0.92s)** |
| ML Integration Tests | `python -m unittest discover -s ml/integration/tests -v` | **7 passed (5.62s)** |
| ML Core Unit Tests | `python -m unittest discover -s ml/tests -v` | **6 passed (2.98s)** |
| Frontend Stage 2.4 Assistant Suite | `node scripts/run-stage24-tests.mjs` | **5 passed (0.32s)** |
| Frontend Stage 3.5 Voice Policy Suite | `node scripts/run-stage35-voice-tests.mjs` | **4 passed (0.25s)** |
| Frontend Stage 4.6 Offline Sync Suite | `node scripts/run-stage46-sync-tests.mjs` | **2 passed (0.36s)** |
| TypeScript & Production Build | `.\node_modules\.bin\tsc.cmd --noEmit && npm.cmd run build` | **0 TS errors; built `dist/` in 2.58s** |
