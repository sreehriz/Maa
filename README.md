# Maa — Offline-First Maternal Healthcare Platform

**Tagline:** *Care begins with connection.*

Maa is an offline-first maternal healthcare platform designed to connect pregnant women in rural India with ASHA workers for continuous pregnancy monitoring, timely risk identification, and coordinated care.

## Phase 1 Scope (Current Foundation)

This repository currently implements the Phase 1 authentication and brand foundation:
- Official brand identity (`#FFCED8` Pastel Pink, `#FFDDDD` Blush Rose, `#FFF4DE` Warm Cream, `#FFE8C4` Soft Peach)
- Editorial typography (`Libre Baskerville` + `Inter` with offline system fallbacks)
- Split-screen Portal Selection (`/`), Mother OTP Login (`/login/mother`), and ASHA Worker Login (`/login/asha`)
- Development-only in-memory mock authentication (`MockAuthService` behind `IAuthService`)
- Responsive layouts across desktop, tablet, and mobile viewports

> **Note:** Dashboards, patient registration, IndexedDB/Dexie offline storage, FastAPI integration, and AI/ML risk screening are intentionally deferred to Phases 2–6.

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
