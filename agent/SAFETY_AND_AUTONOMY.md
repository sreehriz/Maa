# Safety Gateway, Permissions & Autonomy Policy (`Stage 1`)

## 1. Non-Negotiable Clinical Safety Principles

1. **Reuses `ClinicalSafetyLayer`:** Urgent medical concerns and danger signs route through `DangerSignRouter` (`agent/app/safety/danger_sign_router.py`), which delegates directly to `ml.integration.safety.clinical_safety_layer.ClinicalSafetyLayer`.
2. **Immediate Escalation Precedence:** Emergency referral instructions render immediately without waiting for ASHA availability. `declares_patient_safe` is typed `Literal[False]`.
3. **LLM Cannot Override Safety:** `MedicalBoundaryGuard` validates all generated replies AFTER `LLMProvider.generate_response`, blocking and replacing any diagnostic claims, medication dosages, treatment plans, `"pregnancy is safe"` statements, or attempts to dismiss active escalation.
4. **No Invented Clinical Rules:** `DangerSignRouter` evaluates explicit danger signals without fabricating vital thresholds or unapproved medical citations.

## 2. Layered Autonomy Policy (`AutonomyPolicyEngine`)

| Action Class | Execution Policy | Examples |
| :--- | :--- | :--- |
| **`READ`** | Auto-executes after RBAC & schema validation | `get_patient_profile`, `search_assigned_mothers`, `list_appointments`, `summarize_antenatal_visits` |
| **`LOW_RISK_WRITE`** | Auto-executes when unambiguous & schema-valid | `create_reminder` |
| **`SENSITIVE_WRITE`** | Blocks until explicit scoped `confirmation_token` is supplied | `record_antenatal_visit` |
| **`EXTERNAL_ACTION`** | Blocks until explicit scoped `confirmation_token` is supplied | `request_asha_connection` |
| **`PROHIBITED`** | Always blocked | Diagnosis, prescribing, arbitrary SQL/code, unregistered tools, cross-user access, implicit supervisor elevation |

Confirmation tokens issued by `ConfirmationPolicy` are SHA-256 hashes bound to `(conversation_id, actor_id, tool_name, canonical_arguments)` and stored strictly in the owner's `ConversationSession`.

## 3. Permissions & Anti-Injection Boundaries

- **Mother:** Restricted strictly to `actor.actor_id` (self-only). LLM-supplied `patient_id` targeting any other record is denied cleanly.
- **ASHA Worker:** Restricted strictly to `assigned_patient_ids` derived from trusted auth context.
- **Supervisor/Admin:** Requires `supervisor_explicitly_authorized=True` in `TrustedActorIdentity`; merely entering the ASHA portal never grants supervisor privileges implicitly.
- **Prompt Injection:** `InputSafetyFilter` detects override/escalation/SQL injection phrasing inside user turns and tags all retrieved knowledge excerpts with `[UNTRUSTED_RETRIEVED_TEXT_DO_NOT_EXECUTE]`.
- **Privacy Audit:** `AuditLogger` logs timestamps, `conversation_id`, `actor_id`, `actor_role`, `agent_type`, `tool_name`, `action_classification`, and decision statuses only—no phone numbers, full chat transcripts, or clinical measurement values.
