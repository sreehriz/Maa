# Mother — Phase 5B End-to-End Experimental ML API & Setup Guide

> [!WARNING]
> **Experimental Status & Auth Security Blocker:** Both ML models remain **experimental and not clinically validated**. Furthermore, because the current frontend uses development-only `MockAuthService` (`src/services/authService.ts`) without server-side password/OTP verification, Phase 5B uses a clearly marked **development-only HMAC session adapter** (`POST /api/ml/dev-auth/session`). Do not expose this API publicly or deploy to production without replacing `/api/ml/dev-auth/session` with server-verified user credentials and OAuth2/JWT authentication.

## 1. Phase 5B End-to-End Architecture

```mermaid
flowchart LR
    ASHA["ASHA Worker Portal (React + TypeScript)"] -->|1. Login via existing AuthContext| MOCK["MockAuthService (Dev UI Auth)"]
    ASHA -->|2. Patient Profile & Danger Signs| UI["ExperimentalMlScreeningSection.tsx"]
    UI -->|3. Danger signs active?| PROT["Immediate Protocol Referral Banner (Zero ML Latency)"]
    UI -->|4. Check navigator.onLine| NET{"Online?"}
    NET -->|No / Offline| OFF["Display ML Unavailable Offline; Keep Local Dexie History Readable"]
    NET -->|Yes| CLIENT["mlApiClient.ts (/api/ml/...)"]

    CLIENT -->|POST /api/ml/dev-auth/session| DEVAUTH["DevOnlyAuthAdapter (HMAC Bearer Token)"]
    CLIENT -->|POST + Bearer Token| API["FastAPI App (ml/api/app.py)"]

    API --> RBAC["Server-Side PatientAssignmentRegistry (maternal_dataset.csv -> ASHA001..ASHA061)"]
    RBAC -->|403 Forbidden if unassigned / cross-patient| ERR403["Access Denied Response"]
    RBAC -->|Authorized| SVC1["POST /api/ml/patient-high-risk/predict -> PatientHighRiskService"]
    RBAC -->|Authorized| SVC2["POST /api/ml/maternal-risk/predict -> MaternalRiskService"]

    SVC1 --> SAFE["ClinicalSafetyLayer (Non-diagnostic, Protocol Override)"]
    SVC2 --> SAFE
    SAFE --> RESP["Structured PredictionResponse (experimental_flag=true)"]

    RESP -->|Save screening record separately| DEXIE["IndexedDB Dexie v5: mlPredictions Store (local-only)"]
    ASHA -->|Confirmed measurements & visits| CLIN["IndexedDB Dexie: mothers & antenatalVisits (Unchanged by ML)"]
```

## 2. API Reference (`ml/api/app.py`)

| Method & Path | Purpose | Auth Required | Status Codes |
| :--- | :--- | :--- | :--- |
| `GET /api/ml/health` | Sanitized readiness flags for both ML services (`ready` / `unavailable`, never exposes filesystem paths) | No | `200` |
| `GET /api/ml/models` | Separated metadata cards, features, and clinical limitations for Model 1 & Model 2 | No | `200` |
| `POST /api/ml/dev-auth/session` | **Dev-only** token adapter issuing HMAC-SHA256 bearer token for active `AuthContext` sessions (`ASHA_WORKER`, `MOTHER`, `SUPERVISOR`, `ADMIN`) | No (Dev adapter) | `200`, `400`, `403` |
| `POST /api/ml/patient-high-risk/predict` | Runs Model 1 (`patient_high_risk_model.joblib`, `maternal_dataset.csv`) | Bearer Token | `200`, `401`, `403`, `422`, `503` |
| `POST /api/ml/maternal-risk/predict` | Runs Model 2 (`maternal_risk_level_model.joblib`, `Maternal Health Risk Data Set.csv`, converts `mg/dL -> mmol/L` & `°C -> °F`) | Bearer Token | `200`, `401`, `403`, `422`, `503` |

### Server-Side Authorization Guarantees
- Request schemas (`PredictionRequestPayload`) set `extra="forbid"` so browser-supplied RBAC overrides or `assigned_patient_ids` arrays are rejected (`422`).
- `PatientAssignmentRegistry` resolves `ASHA001..ASHA061 -> P001..P609` strictly on the server side matching `src/utils/ashaAllocation.ts`.
- HTTP middleware (`mother.ml.api`) logs only `method`, `path`, `status`, and `duration_ms`—zero patient names, phones, or vital measurements.

## 3. Local Development Setup

### Prerequisites
- Python 3.11+ with `fastapi`, `uvicorn`, `joblib`, `pandas`, `scikit-learn`, `httpx`
- Node.js + npm

### Commands

1. **Start the Python FastAPI ML Backend (port 8000):**
   ```powershell
   python -m uvicorn ml.api.app:app --host 127.0.0.1 --port 8000
   ```
2. **Start the React + Vite Frontend (port 5173, proxies `/api` to `127.0.0.1:8000`):**
   ```powershell
   npm.cmd run dev -- --port 5173
   ```
3. **Run All Automated Test & Build Suites:**
   ```powershell
   python -m unittest discover -s ml/api/tests -v
   python -m unittest discover -s ml/integration/tests -v
   python -m unittest discover -s ml/tests -v
   npx tsc --noEmit
   npm.cmd run build
   ```
