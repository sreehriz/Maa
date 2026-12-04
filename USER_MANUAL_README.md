# Mother — User & Portal Manual Book

**Tagline:** *Care begins with connection.*  
**Platform Type:** Offline-first maternal healthcare web platform connecting pregnant mothers and ASHA workers in rural India.

---

## Table of Contents

1. [Getting Started & Running the Application](#1-getting-started--running-the-application)
2. [Portal Selection, Language & Theme Controls](#2-portal-selection-language--theme-controls)
3. [ASHA Worker Portal — Complete Feature Guide](#3-asha-worker-portal--complete-feature-guide)
   - [3.1 Signing In as an ASHA Worker](#31-signing-in-as-an-asha-worker)
   - [3.2 Dashboard Navigation Overview](#32-dashboard-navigation-overview)
   - [3.3 Overview & Assigned Mothers Roster (`My Patients`)](#33-overview--assigned-mothers-roster-my-patients)
   - [3.4 Registering a New Mother (`/asha/mothers/register`)](#34-registering-a-new-mother-ashamothersregister)
   - [3.5 Mother Profile, Measurements & Editing (`/asha/mothers/:motherId`)](#35-mother-profile-measurements--editing-ashamothersmotherid)
   - [3.6 Experimental ML Screening Support (ASHA Only Research Preview)](#36-experimental-ml-screening-support-asha-only-research-preview)
   - [3.7 Recording & Reviewing Antenatal Visits (`/asha/mothers/:motherId/visits/new`)](#37-recording--reviewing-antenatal-visits-ashamothersmotheridvisitsnew)
   - [3.8 ASHA Community Chat (Real-Time & Offline-Resilient Coordination)](#38-asha-community-chat-real-time--offline-resilient-coordination)
   - [3.9 Visits & Follow-ups, Health Records, Notifications & All Patients](#39-visits--follow-ups-health-records-notifications--all-patients)
4. [Mother Portal — Complete Feature Guide](#4-mother-portal--complete-feature-guide)
   - [4.1 Phone-Number Verified Access Rule](#41-phone-number-verified-access-rule)
   - [4.2 Signing In with OTP (`/login/mother`)](#42-signing-in-with-otp-loginmother)
   - [4.3 Mother Dashboard Sections (`/mother/dashboard`)](#43-mother-dashboard-sections-motherdashboard)
5. [Offline-First Storage & Data Privacy Rules](#5-offline-first-storage--data-privacy-rules)
6. [Quick Troubleshooting](#6-quick-troubleshooting)

---

## 1. Getting Started & Running the Application

### Quick Start (Frontend Only — Core Portals & IndexedDB)
```powershell
npm install
npm.cmd run dev -- --port 5173
```
Open **`http://localhost:5173/`** in your browser. On first launch, the local browser database (`MotherHealthcareDB` in IndexedDB via Dexie.js v5) automatically seeds:
- **61 fictional demo ASHA worker accounts:** `ASHA001` through `ASHA061` (documented in [ASHA_WORKERS_README.md](ASHA_WORKERS_README.md))
- **609 synthetic demonstration maternal records:** `P001` through `P609` (~10 patients per ASHA worker)

### Full Stack Start (Including Experimental ML Screening API)
If you want to use the **Experimental ML Screening Support** panel inside a patient profile:
```powershell
# Terminal 1 — Start Python FastAPI ML backend
python -m uvicorn ml.api.app:app --host 127.0.0.1 --port 8000

# Terminal 2 — Start React + Vite frontend (proxies /api -> 127.0.0.1:8000)
npm.cmd run dev -- --port 5173
```

### Optional Real-Time Multi-Device Chat Setup (Supabase)
By default, **ASHA Community** works out-of-the-box across same-origin localhost tabs (`http://localhost:5173`) using `BroadcastChannel` + `localStorage` + IndexedDB fallback. To sync ASHA Community messages across separate ports, devices, or browsers:
1. Run [supabase/asha_community_messages.sql](supabase/asha_community_messages.sql) in your Supabase project SQL editor.
2. Copy [.env.example](.env.example) to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

---

## 2. Portal Selection, Language & Theme Controls

- **Portal Entry (`/`):** Choose between **Continue as Mother** (`/login/mother`) or **Continue as ASHA Worker** (`/login/asha`).
- **Language Switcher:** Toggle between **English (`EN`)** and **Hindi (`हिन्दी`)** using the top-right switcher on the authentication screens.
- **Light / Dark Theme Toggle:** Switch between the warm cream/pastel palette (Light Mode) and low-glare dark surfaces (Dark Mode) from any header or login page.

---

## 3. ASHA Worker Portal — Complete Feature Guide

### 3.1 Signing In as an ASHA Worker or Supervisor
1. Open `/` and select **Continue as ASHA Worker** (or visit `/login/asha`).
2. Enter your **ASHA Worker ID** (for example `ASHA001` through `ASHA061`, or a worker's registered 10-digit mobile number) **OR** a **Supervisor ID** prefixed with `supervisor` (e.g., `supervisor001`, `supervisor002`). The portal automatically detects the `SUPERVISOR` role from the `supervisor*` ID prefix without needing a separate login screen.
3. Enter a **password** (minimum **6 characters** in the current development mock auth flow).
4. Click **Sign In** to open `/asha/dashboard`.

> **Access Boundary:** Regular ASHA workers see only their assigned mothers (`ASHA001` → `P001`–`P010`). **Supervisors** display a **`Supervisor`** badge beside their ID in the header and sidebar, gain cluster-wide access across alerts, visits, community chat (`Supervisor` sender role), and unlock two supervisor-only sections: **ASHA Workers Directory** and **All Patients Directory**.

### 3.2 Dashboard Navigation Overview
The collapsible left sidebar (`AshaSidebar`) provides 7 standard ASHA sections plus 2 supervisor-only oversight directories:

| Section | URL / Action | Purpose |
| :--- | :--- | :--- |
| **Overview** | `?section=overview` | Live patient/visit/follow-up KPI cards and quick patient access |
| **My Patients** | `?section=mothers` | Searchable, filterable table of assigned mothers + **Register Mother** CTA |
| **ASHA Workers Directory** *(Supervisor only)* | `?section=workers` | Cluster overview of ASHA workers, wards, caseloads, high-risk counts, and one-click filter into All Patients |
| **All Patients Directory** *(Supervisor only)* | `?section=all-patients` | Progressive 3-level drill-down directory across all assigned mothers |
| **ASHA Community** | `?section=community` | Persistent real-time coordination chat room for ASHA workers & supervisors |
| **Visits & Follow-ups** | `?section=visits` | Upcoming/completed appointments and follow-up schedule tracking |
| **Health Records** | `?section=records` | Chronological maternal measurement log across assigned visits |
| **Notifications** | `?section=notifications` | Priority care alerts and follow-up reminders |
| **My Profile** | `?section=profile` | Your ASHA worker or Supervisor cluster profile |

### 3.3 Overview & Assigned Mothers Roster (`My Patients`)
- **Live Stat Cards:** Displays Total Mothers assigned to you, Active Pregnancies, Upcoming Visits, and Follow-ups Pending (with high-risk flagged counts).
- **Filtering & Search:** Filter assigned mothers by care status (`All`, `Routine`, `Follow-up`, `Flagged`), by Trimester (`First`, `Second`, `Third`), or search by patient name, `motherId` (`P001`), village, or mobile number.
- **CSV Dataset Import:** When importing additional CSV rows, duplicate IDs are skipped cleanly and valid rows are assigned systematically without overwriting user-created records.

### 3.4 Registering a New Mother (`/asha/mothers/register`)
Click **Register New Mother** to launch the **3-step guided registration form**:
1. **Step 1 — Personal Details:** Full name, date of birth / age, **10-digit Indian mobile number** (this exact number controls Mother Portal sign-in!), optional alternate number, village/address/PIN, preferred language.
2. **Step 2 — Pregnancy Information:** LMP date (automatically calculates Estimated Due Date and current gestational week/trimester, or mark LMP Unknown and enter manual week/EDD), previous pregnancies (parity), pregnancy type (`single`, `multiple`, `not-confirmed`).
3. **Step 3 — Emergency Contact, Assignment & Consent:** Emergency family contact, health centre, ASHA assignment confirmation, and mother consent checkbox.
- Saving generates the next sequential `motherId` (e.g., `P610`), records `assignmentHistory`, and initializes **Awaiting measurement (`pending`)** health slots (never fabricating vitals for newly registered mothers).

### 3.5 Mother Profile, Measurements & Editing (`/asha/mothers/:motherId`)
Clicking any assigned mother opens her full clinical chart:
- **Edit Profile & Phone Number:** Update address, pregnancy details, or **mobile number** directly (`Edit Profile`). Saving immediately updates what mobile number grants her access to the Mother Portal.
- **Maternal Health Measurements Card:** View and record/update 7 core vital fields with strict provenance badges (`Demo estimate`, `Awaiting measurement`, `Recorded by ASHA`, `Updated`):
  - Systolic BP (`mmHg`) & Diastolic BP (`mmHg`)
  - Weight (`kg`)
  - Blood Sugar (`mg/dL`)
  - Haemoglobin (`g/dL`)
  - Heart Rate (`bpm`)
  - Body Temperature (`°C`)
  - Other clinical notes
- Saving measurements updates `latestMeasurements` AND appends a chronological snapshot to `antenatalVisits`.
- **Archive Profile:** Moves an active profile out of active rosters while preserving full audit history in IndexedDB.

### 3.6 Experimental ML Screening Support (ASHA Only Research Preview)
Located below **Maternal Health Measurements** inside `/asha/mothers/:motherId`:
- **Approved Clinical Danger-Sign Check (Top Strip):** Toggle observed danger signs (`Vaginal bleeding`, `Convulsions / fits`, `Severe headache`, `Blurred vision`, `Difficulty breathing`, `High fever`, `Reduced fetal movement`). Whenever any sign is active, an **Immediate Clinical Referral Protocol Active** alert appears immediately without waiting for ML.
- **Two Separate Models:**
  - **Model 2 — Maternal Health Risk Vitals** (`low risk` / `mid risk` / `high risk`; checks Age, BP, Blood Sugar, Body Temp, Heart Rate; converts `mg/dL -> mmol/L` and `°C -> °F` on the Python API).
  - **Model 1 — Antenatal History Screening** (`Yes` / `No`; checks age, parity, gravida, ANC visits, gestational weeks).
- **Incomplete/Demo Data Guard:** By default, synthetic `Demo estimate` measurements are **not** scored silently (`incomplete_input`). Record actual ASHA vitals above or explicitly check **Allow synthetic demo baseline measurements (development testing only)** to run a dev test.
- **Isolated Screening History:** Completed screening runs are stored separately in Dexie's `mlPredictions` table (`origin: server-api`, `syncStatus: local-only`) and **never alter** the mother's confirmed medical records or antenatal measurements.
- **Offline Behavior:** When offline, running new predictions is disabled with a clear offline notice while saved prediction history remains viewable.

### 3.7 Recording & Reviewing Antenatal Visits (`/asha/mothers/:motherId/visits/new`)
Click **Record Antenatal Visit** on a mother's profile to complete the 4-step ANC workflow:
1. **Visit & Pregnancy:** Date, visit type (`Home visit`, `Health centre visit`, `Hospital visit`, `Other`), location, and gestational week at time of visit.
2. **Vitals & Symptoms:** Record BP, weight, Hb, other notes, and Section D reported symptoms (explicitly supporting `No symptoms reported`, `Symptoms reported`, or `Unknown / Not assessed`).
3. **Notes & Referral:** Mother's concerns, worker notes, advice given, referral advised status/destination/status, and follow-up date.
4. **Review & Save:** Inspect full summary and persist visit to IndexedDB. Existing visits can be opened read-only at `/asha/mothers/:motherId/visits/:visitId`.

### 3.8 ASHA Community Chat (Real-Time & Offline-Resilient Coordination)
Open **ASHA Community** from the sidebar:
- **View Live Feed:** Sent messages align right (with `Sent live` / `Saved locally` / `Failed — Retry` badges); received messages align left showing sender name, worker ID (`ASHAxxx`), role (`ASHA Worker`), and timestamp.
- **Connection Badge:** Header displays `Supabase Realtime Connected` (live DB sync), `Cross-Tab Sync (Local Fallback)` (BroadcastChannel + `localStorage` across same-origin localhost tabs), or `Offline Mode — Cached Locally`.
- **Send & Keyboard Shortcut:** Type in the composer and press **Enter** to send (**Shift+Enter** for a new line).
- **Members Drawer:** Click **Members** to inspect the ASHA workers roster, villages, and patient counts.
- **Privacy Guardrail:** Share general coordination updates only—never post patient names, phone numbers, or private clinical details.

### 3.9 Visits & Follow-ups, Health Records & Supervisor Oversight Directories
- **Visits & Follow-ups:** Track scheduled appointments and update completion/missed status.
- **Health Records:** Browse chronological vital measurement logs recorded across your patients.
- **ASHA Workers Directory *(Supervisor only)*:** Lists registered ASHA workers (`ASHA001`–`ASHA061`) with ward/centre, total active patients, high-risk case count, sorting controls, and a one-click **Filter All Patients** action.
- **All Patients Directory *(Supervisor only)*:** Structured 3-level progressive flow:
  1. **Level 1 (Overview & Search):** Summary KPIs (*Total Patients*, *High-Risk Cases*, *Upcoming Check-ups*, *Active ASHA Workers*), real-time search bar, quick risk pills (`All`, `High Risk`, `Moderate`, `Normal`, `Due Soon`), and List / Group-by-ASHA view toggle.
  2. **Level 2 (Scan-Friendly Summary Cards):** Compact paginated cards showing Patient Name & ID, Risk Status Badge, Gestational Week/Stage, Assigned ASHA Worker, and Next Visit Date.
  3. **Level 3 (Slide-Over Detail Drawer):** Clicking any patient opens a tabbed drawer (*Overview & Vitals*, *Antenatal Visit History*, *Assigned ASHA Worker & Notes* with patient reassignment, and *Alerts & Reminders*) without losing your search/filter position.

---

## 4. Mother Portal — Complete Feature Guide

### 4.1 Phone-Number Verified Access Rule
A Mother can **only** sign in to her account by entering an **active 10-digit mobile number recorded in her profile by an ASHA worker**.
- Unrecognized or unrecorded mobile numbers are rejected at the OTP request step (`"No active mother account matches this phone number..."`).
- Archived patient records cannot sign in.
- Once authenticated, RBAC restricts all queries strictly to **her own** `motherId` and `mobileNumber` (`assertCanReadPatient`).

### 4.2 Signing In with OTP (`/login/mother`)
1. On `/`, click **Continue as Mother** (or open `/login/mother`).
2. Select country code (`+91 (IN)` default) and enter the **exact mobile number recorded by your ASHA worker**.
3. Click **Send OTP**.
   - In development mode, an ephemeral 6-digit mock OTP banner appears with a convenient **Auto-fill** button (valid for 180 seconds in volatile memory).
4. Enter (or auto-fill) the 6-digit OTP and click **Verify & Continue** to open `/mother/dashboard`.

### 4.3 Mother Dashboard Sections (`/mother/dashboard`)
Every section displays live personal data from the signed-in Mother's IndexedDB profile:

| Sidebar Tab | What You See |
| :--- | :--- |
| **Overview** | Pregnancy week & trimester progress (`PregnancyOverview`), 4 Health Overview metric cards (`Blood Pressure`, `Weight`, `Haemoglobin`, `Next Checkup`), trimester milestone timeline, next scheduled appointment, assigned ASHA worker contact card, recent health updates, and reminders |
| **My Pregnancy** | Full gestational progress banner, Estimated Due Date (EDD), and trimester-by-trimester educational timeline (`1st`, `2nd`, `3rd Trimester`) |
| **Health Records** | Complete vital metric cards (showing whether each reading is recorded by ASHA vs baseline/pending) + full list of recorded ANC check-up updates |
| **Appointments** | Next scheduled antenatal visit (`Date & Time`, `Location / Health Centre`, `Assigned ASHA Worker`, `Visit Note`) + ASHA contact card |
| **Notifications** | Reminders and antenatal care tips |
| **My ASHA Worker** | Your assigned ASHA worker's name, Worker ID, village/health centre cluster, recorded contact number, and upcoming check-up card |
| **Profile** | Your registered `fullName`, `motherId`, `Recorded Mobile Number`, `Village & Health Centre`, `Estimated Due Date`, and assigned ASHA worker |

---

## 5. Offline-First Storage & Data Privacy Rules

- **Primary Local Persistence:** Clinical profiles, measurements, ANC visits, appointments, assignment history, and ML screening history live locally in browser IndexedDB (`MotherHealthcareDB` v5 via Dexie.js).
- **Separate Clinical vs. Experimental Tables:** Experimental ML screening results live strictly in `mlPredictions` and never mutate `mothers` or `antenatalVisits`.
- **Session Safety:** Mock OTPs, dev ML bearer tokens, and active React auth sessions are stored strictly in volatile memory (never leaked to `localStorage`).

---

## 6. Quick Troubleshooting

| Issue | Resolution |
| :--- | :--- |
| **"No active mother account matches this phone number"** | Ask an ASHA worker (e.g., `ASHA001`) to sign in and register your mobile number or update an existing patient's `Mobile Number` on their profile page. |
| **ML Screening button disabled / "Offline Mode"** | Reconnect to the network and verify the FastAPI ML backend is running on port `8000` (`GET /api/ml/health` returns `status: "ok"`). |
| **ML Screening returns `incomplete_input` on a demo patient** | Demo patients carry `Demo estimate` vitals (`isSynthetic: true`). Either record real measurements in **Maternal Health Measurements** or enable *"Allow synthetic demo baseline measurements (development testing only)"*. |
| **Cross-tab chat works in same port tabs but not across different ports** | Same-origin `BroadcastChannel` + `localStorage` only shares across identical origin (`host:port`). Configure Supabase in `.env.local` for cross-port/cross-device real-time delivery. |
