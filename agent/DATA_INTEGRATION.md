# MOTHER — Stage 2.3 & Stage 4.6 Persistent Data Integration & Offline Sync Architecture

**Status:** Stage 2.3 Persistent Application Data + Stage 4.6 Manual Sync Queue (`OfflineSyncQueueManager` -> `POST /api/assistant/sync`) Verified

## Sync Capability Distinction
- **Local offline functionality:** Implemented & Tested (`MotherHealthcareDB` via Dexie.js + deterministic offline `DangerSignRouter`).
- **Manually triggered sync:** Implemented & Tested (`OfflineSyncQueueManager.syncPendingManually` -> `/api/assistant/sync` -> `SqliteApplicationDataAdapter`).
- **Automatic background sync:** Not implemented (explicit manual sync / reconnect button required).
- **Live multi-device sync:** Not implemented (deferred to central multi-tenant cloud DB stage).

---

## 1. Cross-Runtime Data Architecture

Browser IndexedDB (`MotherHealthcareDB` via Dexie.js) and Python FastAPI (`agent/`) operate in separate runtimes and **do not directly access each other's local storage**:

```text
Browser Runtime (React + Dexie.js)
  └── src/services/agentDataAdapter.ts
        ├── Uses AccessActor + assertCanReadPatient / assertCanMutatePatient
        ├── Reads/writes MotherHealthcareDB (mothers, antenatalVisits, appointments, notifications)
        ├── Prevents local duplicate reminders / duplicate ANC visits
        └── Exports PII-minimized OfflineVisitSyncPayload / OfflineReminderSyncPayload
               │
               ▼ (Authenticated HTTP + Bearer Token when online)
Python Agent Server Runtime (agent/)
  ├── POST /api/assistant/sync & /api/assistant/message (FastAPI + DevOnlyAuthAdapter)
  └── agent/app/data/base_adapter.py (ApplicationDataAdapter ABC + Boundary RBAC)
        ├── SqliteApplicationDataAdapter (disk SQLite DB: MOTHER_AGENT_DB_PATH)
        └── InMemoryApplicationDataAdapter (Stage 1 Stage1ApplicationDataStore compat)
```

---

## 2. Connected Tools & Data-Access Guarantees

All 9 registered tools delegate strictly through `ToolExecutionContext.resolve_adapter()` inside `agent/app/data/`:
- `get_patient_profile`, `search_assigned_mothers`, `prepare_followup_plan`, `identify_pending_followups`, `summarize_antenatal_visits`, `list_appointments`, `create_reminder`, `record_antenatal_visit`, `request_asha_connection`.
- **Parameterized Queries Only:** `SqliteApplicationDataAdapter` executes strictly parameterized `?` statements; LLM outputs can never formulate SQL.
- **Boundary Authorization:** Patient ownership (`MOTHER` self-only), ASHA live record assignment (`record.assigned_asha_id`), and explicit supervisor authorization (`supervisor_explicitly_authorized=True`) are checked directly inside the adapter boundary even after bearer-token parsing.
- **Duplicate Prevention:** Reminders enforce `UNIQUE(patient_id, title_norm, due_date)` + `idempotency_key`; ANC visits enforce semantic composite matching + `idempotency_key`.
- **Conflict Handling & Sync Status:** `sync_offline_records()` classifies outcomes explicitly (`synced`, `idempotent_replay`, `conflict_rejected`, `failed_sync`) and preserves newer server records when client timestamps or expected versions are stale.

---

## 3. Environment Setting & Privacy

- Optional server database path: `MOTHER_AGENT_DB_PATH` (filesystem path never exposed in `/api/assistant/health`, responses, or error strings; unset defaults safely to `in_memory`).
- `AgentOrchestrator` strips `full_name`, `village`, `phone`, `mobile`, `email`, `address`, and `confirmation_token` before forwarding tool results to external LLM providers.

---

## 4. Honest Limitations
1. Direct Python-to-browser-IndexedDB reads are impossible across runtimes; browser records reach Python SQLite strictly via authenticated sync (`POST /api/assistant/sync`).
2. `PatientAssignmentRegistry` uses `DevOnlyAuthAdapter` HMAC tokens and must be replaced with production server-side identity/auth before public deployment.
3. No React chat drawer UI, microphone controls, STT, or TTS have been connected yet.
