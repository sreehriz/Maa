# MOTHER — Performance & Reliability Report (Stage 4.7)

**Environment:** Compiled Vite `dist/` bundle (`vite preview`) + local Uvicorn FastAPI (`ml.api.app:app`) measured in headless Desktop Chromium (`145.0.7632.6`), Microsoft Edge, and Google Chrome.

---

## 1. Measured Browser Telemetry

| Metric | Measured Value | Target / Observation |
| :--- | :--- | :--- |
| Initial Time-to-First-Byte (`ttfbMs`) | `4 ms` | Local production preview server |
| `domContentLoadedMs` | `1001 ms` | Initial portal hydration + Dexie initialization |
| `loadEventMs` | `1006 ms` | Complete initial load within ~1.0s |
| Large Cluster (`609` patients) Live Search Latency | **Chromium: `26 ms`**, **Edge: `31 ms`**, **Chrome: `31 ms`** | Instantaneous client-side filtering & Level-3 drawer drill-down |
| Initial DOM Node Count (`domNodesInitial`) | `783` nodes | Lightweight React tree |
| Post-Stress DOM Node Count (`domNodesAfterLoops`) | `244` nodes (after 18 rapid tab transitions) | **Zero DOM node leaks** |
| Initial JS Heap (`usedHeapInitialBytes`) | `8,918,031` bytes (~`8.51 MB`) | Measured via Chromium `performance.memory` |
| Post-Loop JS Heap (`usedHeapAfterBytes`) | `13,927,488` bytes (~`13.28 MB`) | Bounded memory growth after 609-row Dexie seeding + ML + Community + 18 switches |
| Production JS Bundle Size (`dist/`) | `1,155.12 kB` (`292.07 kB` gzip) | **Advisory Note:** Exceeds 500 kB Vite chunk warning; candidate for `React.lazy` route splitting later |

---

## 2. Slow-Network, Offline & Reliability Tests

- **Slow Network Simulation:** Added `+600ms` synthetic latency on `/api/assistant/health` before Supervisor login → UI rendered cleanly with non-blocking health indicator transitions (`Connected (gemini)`).
- **Offline Transition Recovery:** Switched browser context offline mid-session (`context.setOffline(true)`) → newly registered synthetic Mother (`Test Rekha Devi`) remained visible in IndexedDB `My Patients`; reconnected cleanly (`setOffline(false)`).
- **Real `20s` Timeout Recovery (from Stage 4.8 matrix):** Verified real `AbortController` cancellation at `20000ms` preserves user draft and succeeds cleanly on retry.
- **Repeated Interaction Stability:** 18 rapid navigation/panel cycles (`Visits & Follow-ups`, `Health Records`, `Notifications`) completed with `0` console errors and `0` uncaught `pageerror` exceptions.
