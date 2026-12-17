# Approved Tool Registry (`agent/app/tools/`)

Every tool registered in `ToolRegistry` declares its `allowed_roles`, Pydantic `input_schema` (`extra="forbid"`), `output_schema`, `action_class`, `confirmation_required`, validation rules, and audit contract, backed by `ApplicationDataAdapter` (`SqliteApplicationDataAdapter` or `InMemoryApplicationDataAdapter`). Unregistered tool names raise `UnregisteredToolError` and are blocked before execution.

| Tool Name | Action Class | Confirmation Required | Allowed Roles | Input / Output Schemas | Data Adapter Method | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `get_patient_profile` | `READ` | No | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `GetPatientProfileInput` / `Output` | `get_patient_profile` | Read permitted pregnancy overview and missing-fields summary |
| `list_appointments` | `READ` | No | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `ListAppointmentsInput` / `Output` | `list_appointments` | List scheduled/past antenatal appointments for authorized patient |
| `summarize_antenatal_visits` | `READ` | No | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `SummarizeAntenatalVisitsInput` / `Output` | `list_antenatal_visits` | Summarize recorded ANC visits (`limit` 1–20) |
| `list_reminders` | `READ` | No | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `ListRemindersInput` / `Output` | `list_reminders` | View scheduled, completed, or cancelled reminders within scope |
| `create_reminder` | `LOW_RISK_WRITE` | No | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `CreateReminderInput` / `Output` | `create_reminder` | Schedule non-duplicate reminder (`title`, `YYYY-MM-DD` `due_date`, `idempotency_key`) |
| `update_reminder` | `LOW_RISK_WRITE` | No | `MOTHER`, `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `UpdateReminderInput` / `Output` | `update_reminder` | Complete, cancel, or reschedule an authorized reminder |
| `search_assigned_mothers` | `READ` | No | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `SearchAssignedMothersInput` / `Output` | `search_assigned_mothers` | Search cohort strictly assigned to ASHA worker |
| `identify_pending_followups` | `READ` | No | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `IdentifyPendingFollowupsInput` / `Output` | `identify_pending_followups` | List assigned flagged/follow-up mothers needing attention |
| `prepare_followup_plan` | `READ` | No | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `PrepareFollowupPlanInput` / `Output` | `get_patient_profile` | Generate non-diagnostic ASHA coordination checklist |
| `prepare_community_outreach` | `READ` | No | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `PrepareCommunityOutreachInput` / `Output` | `build_community_outreach_summary` | Prepare anonymized cohort outreach counts & awareness schedule |
| `record_antenatal_visit` | `SENSITIVE_WRITE` | **Yes** | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `RecordAntenatalVisitInput` / `Output` | `record_antenatal_visit` | Log validated ANC visit (`systolic_bp > diastolic_bp`, idempotency enforced) |
| `prepare_referral_draft` | `SENSITIVE_WRITE` | **Yes** | `ASHA_WORKER`, `SUPERVISOR`, `ADMIN` | `PrepareReferralDraftInput` / `Output` | `create_referral_draft` | Prepare protocol-grounded PHC referral draft awaiting clinician review |
| `request_asha_connection` | `EXTERNAL_ACTION` | **Yes** | `MOTHER`, `ASHA_WORKER` | `RequestAshaConnectionInput` / `Output` | `queue_asha_connection` | Queue follow-up request with mother's assigned ASHA worker |
