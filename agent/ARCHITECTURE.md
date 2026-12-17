# MOTHER Agentic AI — Architecture & Data Flow (`Stage 1`)

## 1. End-to-End Request Lifecycle

```mermaid
flowchart TD
    REQ["Client / API Request (/api/assistant/message)"] --> AUTH["Server-Verified Bearer Auth + PermissionGateway"]
    AUTH -->|Invalid / Implicit Supervisor| DENY["401 / status='denied'"]
    AUTH -->|Authorized| CTX["ConversationContextStore (Owner-Isolated Session)"]
    CTX -->|Cross-user session hijack| DENY
    CTX --> INJ["InputSafetyFilter (Untrusted Data & Injection Check)"]
    INJ -->|Injection flagged| BLOCK["status='denied' (policy_enforced)"]
    INJ --> OFF{"Online & Provider Ready?"}
    OFF -->|Offline cloud-only| OFFLINE["status='offline_unavailable'"]
    OFF -->|Provider unconfigured / error| PROV_ERR["status='provider_unavailable'"]
    OFF -->|Ready| NLU["LLMProvider.interpret_intent -> StructuredIntent"]

    NLU --> LANG["LanguageRouter (en, kn, ml, hi, tcy)"]
    LANG --> DANGER{"Urgent / Danger Signs?"}
    DANGER -->|Yes| ESC["DangerSignRouter -> ClinicalSafetyLayer (Immediate Referral)"]
    DANGER -->|No| BOUND["MedicalBoundaryGuard (Block Diagnosis / Rx)"]
    BOUND --> OOS{"Out-of-scope / Uncertain?"}
    OOS -->|Out of scope / Clarify| REPLY
    OOS -->|Tool calls proposed| REG["ToolRegistry + PermissionGateway + AutonomyPolicyEngine"]

    REG -->|PROHIBITED / Unregistered / Bad args| DENY
    REG -->|SENSITIVE_WRITE / EXTERNAL_ACTION| CONF["status='awaiting_confirmation' + Scoped Token"]
    REG -->|READ / Complete LOW_RISK_WRITE| EXEC["Execute Validated Tool & Record Context"]

    EXEC --> GEN["LLMProvider.generate_response + MedicalBoundaryGuard"]
    GEN --> AUDIT["AuditLogger (Zero PII / Vitals)"]
    AUDIT --> REPLY["AssistantTurnResponse"]
```

## 2. Offline-First Behaviour Matrix

| Condition | Behaviour |
| :--- | :--- |
| **Internet unavailable & cloud LLM** | Returns `status="offline_unavailable"` immediately; never pretends cloud AI runs offline. Existing IndexedDB/Dexie patient records remain unaffected. |
| **LLM provider unconfigured** | Returns `status="provider_unavailable"` (`error_detail="llm_provider_not_configured"`); never fabricates hardcoded answers. |
| **LLM provider error/timeout** | Returns `status="provider_unavailable"` (`error_detail="llm_provider_error"`) cleanly with zero partial mutations. |
| **STT / TTS unavailable** | `NullUnconfiguredSTTProvider` / `NullUnconfiguredTTSProvider` report `stt_supported=False` / `tts_supported=False` per language and raise explicit unavailable errors. |

## 3. Existing Code Reuse & Isolation

- Reuses `AccessActorContext` (`ml/integration/schemas/common_types.py`), `check_patient_access` (`ml/integration/services/permissions.py`), `ClinicalSafetyLayer` (`ml/integration/safety/clinical_safety_layer.py`), and `DevOnlyAuthAdapter` / `PatientAssignmentRegistry` (`ml/api/auth.py`).
- Existing `src/` UI, Dexie schema, and `ml/` models/pipelines remain completely untouched in Stage 1.

## 4. Remaining Work for Stage 2

1. Wire concrete `LLMProvider` adapter (server-side API key management via environment secrets—never exposed to Vite frontend).
2. Connect `Stage1ApplicationDataStore` to persistent clinic backend tables (PostgreSQL/Supabase) synchronized safely with browser Dexie IndexedDB.
3. Add verified clinical educational documents to `ApprovedKnowledgeRepository` with clinician sign-off.
4. Integrate `/api/assistant/*` endpoints with React Mother/ASHA assistant drawers and verified voice adapters.
