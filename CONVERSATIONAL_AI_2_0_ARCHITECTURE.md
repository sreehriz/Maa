# MOTHER — Conversational AI 2.0 Architecture Audit & Technical Plan (Sub-stage A)

**Audit Date:** 2026-12-18  
**Scope:** Existing MOTHER React + TypeScript + Vite + Dexie frontend and FastAPI + Python Agentic Backend (`Gemini 2.5 Flash`, 13-tool baseline registry preserved + Conversational AI 2.0 workflow tools, RAG, clinical safety, OIDC/DevAuth RBAC, offline-first sync).  
**Status:** **Sub-stages A–H Complete (Verified)** — Implemented and verified via deterministic Python/JS/Chromium suites plus live `gemini-2.5-flash` Chromium E2E; see companion validation reports for scope and remaining external/human prerequisites.

---

## 1. Current Repository Audit Findings

### 1.1 Voice & Speech Rendering Audit
- **Frontend Voice Helper (`src/services/voiceSessionService.ts`):**
  - `selectMatchingBrowserVoice` (lines 35–44) matches only raw BCP-47 locale (`exact` or prefix), without preferring female, natural/neural voices (e.g., `Microsoft Neerja Online (Natural) - English (India)`, `Microsoft Swara`, `Microsoft Sapna`, `Microsoft Sobhana`, Google female voices) or prioritizing `en-IN` for English.
  - No dedicated **Markdown-to-speech normalizer** exists. `AssistantChatPanel.tsx` passes raw `message.text` straight into `new SpeechSynthesisUtterance(text)` (line 612) and `/api/assistant/voice/synthesize`, causing asterisks (`**`, `*`), headings (`#`), bullet hyphens, code ticks, and URLs to be spoken literally.
  - `AssistantMessageCard.tsx` (line 346) renders `<p className="whitespace-pre-wrap">{message.text}</p>` directly, showing raw `**Patient ID:**` syntax in the visual UI instead of structured React Markdown typography.
  - Playback supports Start/Stop and rate (`0.85x`, `1.0x`, `1.15x`), but lacks **Pause/Resume** and **sentence-chunked pacing** with natural pauses and truncation/summary guards on long responses.
- **Backend TTS (`agent/app/voice/voice_session_manager.py`, `agent/app/providers/text_to_speech/`):**
  - `agent/.env` currently configures `MOTHER_TTS_PROVIDER=unconfigured` (`NullUnconfiguredTTSProvider`). Installed Python runtime contains `fastapi`, `google-genai`, `httpx`, and `pydantic` (no third-party TTS package installed).
  - `VoiceSessionManager.synthesize_speech` currently passes raw input text directly to TTS providers without a `speech_normalizer` sanitization stage.

### 1.2 Multilingual Routing Audit
- `agent/app/core/language_router.py` supports canonical codes `en`, `kn`, `ml`, `hi`, and `tcy` (keeping Tulu strictly separate from Kannada, with `stt_supported=False` and `tts_supported=False` unless verified).
- **Root-Cause Limitation Found:** `AssistantChatPanel.tsx` initializes the conversation dropdown to `'en'` and sends `preferred_language: 'en'` on every request, which `LanguageRouter.resolve_turn_language()` treats as `explicit_language_override = 'en'`, suppressing automatic script/language detection when a mother types or speaks in Hindi/Kannada/Malayalam/Romanised Indian text without first switching the dropdown manually.
- Solution: Introduce explicit **`auto` (Auto-detect)** mode alongside manual language selection (`en`, `kn`, `ml`, `hi`, `tcy`), auto-switching active TTS locale while preserving conversation history and clinical terminology accuracy.

### 1.3 Agent Execution & Tool Registry Audit
All **13 existing approved tools** remain intact behind `ToolRegistry`, `PermissionGateway`, `AutonomyPolicyEngine`, `ConfirmationPolicy`, `MedicalBoundaryGuard`, and `DangerSignRouter`:

| # | Existing Tool | Action Class | Allowed Roles | Gap for Conversational AI 2.0 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `search_assigned_mothers` | `READ` | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse as-is; attach structured patient cards |
| 2 | `get_patient_profile` | `READ` | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse; attach pregnancy progress / health summary card |
| 3 | `prepare_followup_plan` | `READ` | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse as-is |
| 4 | `list_appointments` | `READ` | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse; enrich with `appointment_code` & card rendering |
| 5 | `summarize_antenatal_visits` | `READ` | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse; attach health summary card |
| 6 | `identify_pending_followups` | `READ` | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Enrich with priority/date ordering + overdue flags |
| 7 | `record_antenatal_visit` | `SENSITIVE_WRITE` (confirm) | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse + sync verified write to Dexie |
| 8 | `list_reminders` | `READ` | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse; attach interactive reminder cards |
| 9 | `create_reminder` | `LOW_RISK_WRITE` | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse + sync verified write to Dexie |
| 10 | `update_reminder` | `LOW_RISK_WRITE` | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse + sync verified write to Dexie |
| 11 | `prepare_referral_draft` | `SENSITIVE_WRITE` (confirm) | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse as-is |
| 12 | `prepare_community_outreach` | `READ` | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | Reuse as-is |
| 13 | `request_asha_connection` | `EXTERNAL_ACTION` (confirm) | `MOTHER`, `ASHA_WORKER` | Reuse + explicit `pending_external_delivery` distinction |

**Identified Tool & Adapter Gaps (no existing booking/task tools exist):**
1. **`check_appointment_availability` (`READ`):** Query verified clinic/PHC sub-centre available appointment slots from `ApplicationDataAdapter` (`InMemory` + `SQLite`) instead of letting the LLM invent slots.
2. **`schedule_appointment` (`SENSITIVE_WRITE` / confirmed):** Book a verified slot into `appointments` + update patient `next_visit`, return confirmed `AppointmentDTO`, prevent double-booking, and reflect in browser Dexie (`db.appointments` + `db.mothers`).
3. **`reschedule_appointment` (`SENSITIVE_WRITE` / confirmed or reversible policy-gated):** Reschedule a verified `appointment_code` for own Mother / assigned ASHA patient and persist to DB + Dexie.
4. **`cancel_appointment` (`SENSITIVE_WRITE`, mandatory confirmation):** Cancel a verified `appointment_code` with explicit confirmation token.
5. **`generate_daily_task_summary` (`READ` — ASHA/Supervisor):** Compile prioritized today/this-week follow-ups, overdue appointments, high-risk flagged patients, and pending reminders from verified backend data.
6. **`update_patient_record_notes` (`SENSITIVE_WRITE`, mandatory confirmation — ASHA/Supervisor):** Update permitted coordination notes / next-visit label on assigned mothers with conflict checks (never altering raw ML thresholds or diagnostic fields).
7. **Task Lifecycle Metadata:** Surface explicit execution lifecycle states (`planned`, `awaiting_confirmation`, `executing`, `completed`, `failed`, `pending_external_delivery`) across backend `ExecutedOrProposedAction` and frontend cards.

### 1.4 Frontend Conversational UI & Context Audit
- `AssistantTurnResponse` (`agent/app/core/intent_models.py`, `src/types/assistant.ts`) currently carries `actions`, `source_references`, and `safety_flags`, without dedicated typed `ui_cards` payloads or dual `reply_text` vs `speech_text` fields.
- `ConversationSession` (`agent/app/core/conversation_context.py`) tracks `active_patient_id`, `last_visit_id`, `last_visit_date`, `last_appointment_date`, `last_appointment_location`, `pending_action`, and `pending_clarification`, but lacks `last_appointment_code`, `language_mode`, and structured `task_state`.
- Tailwind CSS v4 glassmorphism styling must strictly preserve `#FFCED8`, `#FFDDDD`, `#FFF4DE`, `#FFE8C4`, high-contrast text (`#49383D` light / `#ECECEC` dark), mobile touch targets (`>= 44px`), and low-bandwidth resilience.

---

## 2. Sub-Stage Implementation Plan (B → H)

| Sub-stage | Deliverable Focus | Planned Components & Tests |
| :--- | :--- | :--- |
| **B** | Markdown-to-speech normalization & natural female voice | `agent/app/voice/speech_normalizer.py`, `src/utils/speechNormalizer.ts`, safe React Markdown renderer (`src/components/assistant/SafeMarkdownText.tsx`), neural female + `en-IN` voice selection, pause/resume, sentence-chunked playback, `speech_text` API field, unit tests for `*`, `**`, `#`, lists, code, URLs, JSON, dates/BP, pause/interrupt. |
| **C** | Multilingual detection, auto-switching & Tulu separation | `auto` vs manual language selector, script + Romanised auto-detection without overwriting unselected languages, auto TTS voice switching across `en`/`kn`/`ml`/`hi`, separate Tulu text-fallback & evaluation cases (`MULTILINGUAL_QUALITY_REPORT.md` prep). |
| **D** | Mother Portal agentic workflows | Add `check_appointment_availability`, `schedule_appointment`, `reschedule_appointment`, `cancel_appointment` across `ApplicationDataAdapter` (`InMemory` & `SQLite`), `MOTHER_AGENT_CONFIG`, `ClarificationEngine`, and Dexie two-way sync on verified writes; test slot booking/reschedule/cancel + RBAC isolation. |
| **E** | ASHA Worker Portal agentic workflows | Add `generate_daily_task_summary` & `update_patient_record_notes` across `ASHA_AGENT_CONFIG`, adapters, and Dexie sync; priority/date-ordered follow-ups, overdue identification, and RBAC boundary verification. |
| **F** | Dynamic interactive glassmorphism UI cards | Add typed Pydantic `UiCardPayload` schemas (`ui_cards` — zero raw HTML/JS) + 12 reusable React cards (Appointments & slot picker, Pregnancy progress, Health summary, Follow-up, Patient, Reminder, Daily tasks, Educational, Risk explanation, Confirmation, Error/Recovery, Emergency Escalation) with working Confirm/Cancel/Reschedule/Quick-Reply/Audio buttons. |
| **G** | Context retention, personalization & rich explanations | Track `last_appointment_code`, `task_state`, `language_mode`, role-adapted response depth (simple reassuring Mother guidance vs operational ASHA detail), structured educational layout, strict cross-patient context isolation. |
| **H** | Full regression, live Gemini/voice QA & final reports | Live & mocked Playwright E2E + backend/security test suites + all 9 Stage 2.0 reports (`VOICE_HUMANIZATION_REPORT.md`, `MARKDOWN_SPEECH_FIX_REPORT.md`, `MULTILINGUAL_QUALITY_REPORT.md`, `AGENT_AUTOMATION_VALIDATION.md`, `INTERACTIVE_CHAT_UI_REPORT.md`, `AGENT_PERMISSION_TEST_RESULTS.json`, `VOICE_TEST_RESULTS.json`). |

---

## 3. Non-Negotiable Safety & Compatibility Invariants
- Never modify ML model thresholds or claim clinical approval without human clinician review.
- Never allow Gemini to invent appointment slots, dates, vitals, or bypass `PermissionGateway`.
- All 13 existing tools and all existing Stage 1–4.7 tests must remain green after every sub-stage.
- All appointment cancellations, clinical visit logs, patient note writes, and external ASHA communications retain explicit single-use `confirmation_token` verification.
