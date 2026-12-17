# Maa — Offline-First Maternal Healthcare Platform

**Tagline:** *Care begins with connection.*

Maa is an offline-first maternal healthcare platform designed to connect pregnant women in rural India with ASHA workers for continuous pregnancy monitoring, timely risk identification, and coordinated care.

## Implemented Capabilities (Through Stage 4)

- Official brand identity (`#FFCED8` Pastel Pink, `#FFDDDD` Blush Rose, `#FFF4DE` Warm Cream, `#FFE8C4` Soft Peach)
- Editorial typography (`Libre Baskerville` + `Inter` with offline system fallbacks)
- Split-screen Portal Selection (`/`), Mother OTP Login (`/login/mother`), and ASHA Worker / Supervisor Login (`/login/asha`)
- Mother & ASHA Dashboards backed by offline-first Dexie.js + IndexedDB
- Unified FastAPI backend (`ml/api/app.py`) with separated experimental ML screening services, Bearer + OIDC-ready auth, security headers & sliding-window rate limiting
- Multilingual Agentic AI Assistant, 13-tool Application Automation, Hybrid Governance RAG, Offline Sync Queue (`POST /api/assistant/sync`), and Ephemeral Voice UI (`STT`/`TTS`)

> **Stage 4 Acceptance Note:** Local integration, RBAC, security headers, offline sync, and Chromium E2E checks pass using synthetic test data and mocked external HTTP adapters. Live Gemini API `200 OK` generation, real production OIDC IdP integration, clinical board approval of WHO/MoHFW guideline texts, and native-speaker (especially Tulu) review remain required before field/clinical deployment.

## Running Locally

```powershell
# Frontend dev server
npm install
npm run dev
npm run build

# Full Agent + E2E Test Suite (offline, mocked LLM/STT/TTS defaults)
python -m unittest discover -s agent/tests -v
```

## Stage 3 Agentic AI, RAG, Multilingual & Voice Architecture

See `agent/README.md` and specialized guides:
- **LLM Setup & Runtime Validation:** `agent/LLM_PROVIDER_SETUP.md` (Gemini 2.5 Flash recommended OpenAI-compatible provider; `NullUnconfiguredLLMProvider` safe fallback without API keys)
- **Approved Tool Registry:** `agent/TOOL_REGISTRY.md` (13 typed tools enforced by `ToolRegistry`, `PermissionGateway`, `AutonomyPolicyEngine`, and `ConfirmationPolicy`)
- **Maternal Knowledge & Hybrid RAG:** `agent/KNOWLEDGE_AND_RAG.md` (strict `pending_review` vs clinician-`approved` governance)
- **Multilingual & Voice Limitations:** `agent/LANGUAGE_SUPPORT.md` and `agent/VOICE_ARCHITECTURE.md` (English, Kannada, Malayalam, Hindi, Tulu; Tulu STT/TTS and offline cloud speech explicitly unverified/unavailable)
- **Auth & Deployment Safety:** `agent/AUTH_AND_SECURITY.md` and `agent/.env.example` (never place server secrets in `VITE_*` variables)

## Offline Font Strategy

Google Fonts (`Libre Baskerville` & `Inter`) are loaded when online, paired with local serif/sans system stacks in `src/styles/globals.css`. For air-gapped PWA packaging, place self-hosted `.woff2` font files in `src/assets/fonts/` and register `@font-face` rules in `src/styles/globals.css`.

## Mock Authentication Notice

`src/services/authService.ts` provides a clearly labelled development-only `MockAuthService`:
- Ephemeral OTPs live only in an in-memory `Map` and are never persisted to `localStorage`.
- No production credentials or real SMS gateways are used.
- `UserRole` includes `"MOTHER" | "ASHA_WORKER" | "ADMIN"`, with `"ADMIN"` reserved strictly for Phase 5 and excluded from the login UI.
