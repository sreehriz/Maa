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

```bash
npm install
npm run dev
npm run build
```

## Offline Font Strategy

Google Fonts (`Libre Baskerville` & `Inter`) are loaded when online, paired with local serif/sans system stacks in `src/styles/globals.css`. For air-gapped PWA packaging, place self-hosted `.woff2` font files in `src/assets/fonts/` and register `@font-face` rules in `src/styles/globals.css`.

## Mock Authentication Notice

`src/services/authService.ts` provides a clearly labelled development-only `MockAuthService`:
- Ephemeral OTPs live only in an in-memory `Map` and are never persisted to `localStorage`.
- No production credentials or real SMS gateways are used.
- `UserRole` includes `"MOTHER" | "ASHA_WORKER" | "ADMIN"`, with `"ADMIN"` reserved strictly for Phase 5 and excluded from the login UI.
