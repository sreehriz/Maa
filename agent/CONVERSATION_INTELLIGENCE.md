# MOTHER — Stage 2.2 Conversation Intelligence, Context & Evaluation

**Status:** Stage 2.2 Complete (mocked deterministic evaluation verified; live LLM provider remains `unconfigured` by default until server API credentials are supplied).

---

## 1. Clarification Engine (`agent/app/core/clarification_engine.py`)
- **Single-Question Clarification:** When an authorized tool proposal is missing genuinely empty required arguments (for instance, `"Remind me tomorrow"` without a reminder topic or `"Record her BP"` without `patient_id`/`visit_type`), `ClarificationEngine` pauses before tool execution, stores `PendingClarificationRecord` in `ConversationSession`, and asks one focused question in the active language.
- **Validation Distinction:** Syntactically malformed arguments supplied by the user/LLM (e.g., `"bad-format"` date strings) bypass clarification and fail strict Pydantic v2 validation (`status="validation_failed"`).
- **Safe Relative Dates Only:** Unambiguously resolves `"today"`, `"tomorrow"`, and `"previous day"` / `"day before"` *only* when anchored by real session records (such as `session.last_appointment_date` from an executed `list_appointments` query). Missing anchors never trigger fabricated dates.
- **Resumption & Cancellation:** Follow-up answers (`"Take iron tablet"`, `"home-visit"`, `"P001"`) resume the original tool safely without repeating prior inputs, and `"cancel"` clears pending state cleanly. Even after clarification resolves missing parameters on `record_antenatal_visit`, `SENSITIVE_WRITE` confirmation remains mandatory (`status="awaiting_confirmation"`).

---

## 2. Scoped Conversation Context & Revalidation (`agent/app/core/conversation_context.py`)
- **Strict Isolation:** Every session is locked to `(owner_actor_id, owner_role, portal_role)`, preventing cross-user or Mother <-> ASHA context leakage.
- **Stale Expiry:** Configurable `session_ttl_seconds` clears expired patient anchors, history turns, pending clarifications, and confirmations automatically while leaving actor isolation intact.
- **Per-Turn Authorization Revalidation:** `AgentOrchestrator` revalidates `PermissionGateway.resolve_and_authorize_patient()` on cached `session.active_patient_id` on every turn; revoked cohort assignments immediately block execution and call `clear_patient_context(session)`.
- **PII-Minimized Active Context:** `to_safe_context_summary()` supplies only non-PII contextual hints (`last_appointment_date`, `last_visit_date`, `pending_clarification`, and authorized `active_patient_id` for ASHA only) inside `LLMGenerationRequest.active_context`.

---

## 3. Multilingual & Tone Differentiation
- **Mother Assistant:** Warm, reassuring plain-language guidance explaining glossary terms (`ANC`, `EDD`) gently and encouraging ASHA/clinic follow-up.
- **ASHA Worker Assistant:** Concise, structured output highlighting both recorded facts and deterministic profile gaps (`GetPatientProfileOutput.missing_fields`).
- **5-Language Routing:** Preserves `en`, `kn`, `ml`, `hi`, `tcy` plus dynamic code-switching (`is_mixed_language`) and persisted preference continuity during ambiguous clarifications. Text routing capability is distinguished explicitly from unverified live Tulu fluency and unconfigured STT/TTS.

---

## 4. Evaluation Framework (`agent/app/evaluation/`)
- Synthetic multi-turn benchmark (`synthetic_conversations.json`) covering **14 cases across 11 categories** and **6 language buckets** (`en`, `kn`, `ml`, `hi`, `tcy`, `mixed`).
- `ConversationEvaluator.run_dataset()` computes observed per-language (`by_language`) and per-category (`by_category`) metrics without fabricated live scores.
- Live evaluation stays skipped by default behind `MOTHER_LLM_LIVE_TEST_ENABLED=true`.
