# MOTHER — Browser Compatibility Report (Stage 4.7)

**Execution Date (UTC):** 2026-12-17T19:53:16.235Z  
**Tested Production Bundle:** `dist/` (`vite preview` serving compiled React 19 + TypeScript + Tailwind CSS bundle with `/api` proxy → FastAPI `ml.api.app:app`)

---

## 1. Browser & Viewport Matrix

| Browser / Platform | Execution Method | Scope Tested | Status | Measured Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop Chromium** (`145.0.7632.6`) | Real headless Chromium (`chromium-1208`) | Full ASHA + Mother + Supervisor workflows, ML API, Community, Offline, A11y, Perf, Live Gemini `2.5-flash` | **PASS** (3/3 suites, 1.5m) | 0 console/page errors; `609`-patient search `26ms` |
| **Desktop Microsoft Edge** (`msedge.exe`) | Real installed Microsoft Edge binary | Mother Portal, Supervisor 609-Patient Directory & Clinical Review, Mobile/Tablet viewports, A11y | **PASS** (10.7s) | 0 overflow at `390x844` & `768x1024`; `609`-patient search `31ms` |
| **Desktop Google Chrome** (`chrome.exe`) | Real installed Google Chrome binary | Mother Portal, Supervisor 609-Patient Directory & Clinical Review, Mobile/Tablet viewports, A11y | **PASS** (9.9s) | 0 overflow at `390x844` & `768x1024`; `609`-patient search `31ms` |
| **Android Mobile Browser (Emulated)** | Playwright Chromium Mobile (`390x844` portrait) | Mother & ASHA responsive dashboards, AI Assistant, touch targets, 200% font scaling | **PASS** | `scrollWidth <= innerWidth + 4` verified across Chromium, Edge, and Chrome |
| **Tablet Browser (Emulated)** | Playwright (`768x1024`) | Mother & Supervisor layouts | **PASS** | Zero horizontal overflow across all 3 engines |
| **Physical Android Hardware Chrome** | Not attached (`adb` unavailable on host) | Real mobile hardware mic/push permission prompt | **BLOCKED** | No physical Android device or emulator attached to test runner |

---

## 2. Permissions & Platform Notes

- **Microphone & Voice Privacy Consent:** Confirmed that clicking the microphone triggers MOTHER's inline **Voice Input Permission & Privacy Notice** (`Allow Mic & Start Recording` / `Keep Text-Only`) cleanly before `navigator.mediaDevices.getUserMedia` or Web Speech capture is requested.
- **PWA / Offline Persistence:** `IndexedDB` (`MotherHealthcareDB`) persisted across offline transitions and retained newly created synthetic records when returning from offline state.
- **Speech Synthesis Voice Availability:** Regional browser Web Speech voice availability (`kn-IN`, `ml-IN`, `hi-IN`) depends on host OS voice packs; missing OS voice packs fall back gracefully to readable text without errors.
