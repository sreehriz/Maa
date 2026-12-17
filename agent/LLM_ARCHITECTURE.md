# MOTHER — Stage 2.1 LLM Architecture & Safety Flow

## 1. Provider Module Design (`agent/app/providers/llm/`)

```text
agent/app/providers/llm/
  ├── base_provider.py              # LLMProvider ABC, LLMGenerationRequest, typed errors
  ├── null_provider.py              # NullUnconfiguredLLMProvider (safe unconfigured fallback)
  ├── openai_compatible_provider.py # OpenAICompatibleLLMProvider over httpx + SecretStr
  ├── response_parser.py            # Fence-tolerant JSON extractor + strict StructuredIntent validator
  └── provider_factory.py           # Env validation & preset selection (create_llm_provider_from_env)
```

`AgentOrchestrator` depends exclusively on the abstract `LLMProvider` contract. Swapping between `gemini`, `openai`, `groq`, `openai_compatible`, `ollama`, or mocked test transports requires **zero changes** to orchestration, RBAC, autonomy, or clinical safety code.

---

## 2. Intent Generation & Response Flow

```text
Authenticated FastAPI Request (/api/assistant/message)
  │  (Bearer token verified via DevOnlyAuthAdapter -> TrustedActorIdentity)
  ▼
AgentOrchestrator.handle_turn()
  ├─► 1. ConversationContextStore isolation ((actor_id, role) check)
  ├─► 2. InputSafetyFilter (blocks prompt injection, role spoofing, arbitrary SQL/code)
  ├─► 3. Pending Confirmation check (verification of SHA-256 scoped confirmation_token)
  ├─► 4. Pre-LLM Danger-Sign Gate (DangerSignRouter -> ClinicalSafetyLayer; NEVER waits on LLM)
  ├─► 5. Offline & Provider Availability Check (offline fallback checks emergencies too)
  ├─► 6. LLMProvider.interpret_intent(redacted LLMGenerationRequest)
  │       └─► response_parser.parse_and_validate_structured_intent() -> StructuredIntent
  ├─► 7. LanguageRouter (en / kn / ml / hi / tcy + dynamic mixed-language tracking)
  ├─► 8. Post-NLU Danger-Sign Precedence & MedicalBoundaryGuard prohibited check
  ├─► 9. Controlled Tool Execution:
  │       ToolRegistry -> Role Allowlist -> PermissionGateway -> Pydantic Validation
  │       -> AutonomyPolicyEngine -> ConfirmationPolicy -> Tool.run()
  ├─► 10. ApprovedKnowledgeRepository ([UNTRUSTED_RETRIEVED_TEXT_DO_NOT_EXECUTE] wrap)
  ├─► 11. LLMProvider.generate_response(minimized LLMGenerationRequest)
  └─► 12. MedicalBoundaryGuard post-check + Redacted PII-Free AgentAuditEvent
```

---

## 3. Data Minimisation: What Is Sent to External Providers vs Kept Local

| Data Category | Sent to Cloud LLM Provider? | Safeguard Applied |
| :--- | :--- | :--- |
| Authenticated `user_message` | Yes (`interpret_intent` & `generate_response`) | Wrapped as `untrusted_user_message` JSON field after prompt-injection inspection |
| Active role summary (`agent_type`, `portal_role`, `system_policy`) | Yes | High-level behavioral rules only; no database credentials or server file paths |
| Role-allowed tool schemas (`available_tool_specs`) | Yes | Only tools permitted for caller's authenticated role are disclosed |
| Conversation history | Redacted summary only | `ConversationContextStore.to_redacted_history()` forwards `role`, `intent=...`, `language`, and optional `patient_ref`—never raw full past medical text from other sessions |
| Tool outputs (`tool_execution_results`) | Redacted subset only | `_sanitize_tool_results_for_llm()` removes `phone`, `mobile`, `email`, `address`, `confirmation_token`, `aadhaar`, `raw_id`, `full_name`, `village`, and failed action internals; full permitted records remain local in `AssistantTurnResponse.actions` |
| API Keys (`MOTHER_LLM_API_KEY` / `GEMINI_API_KEY`) | Never in prompts or responses | Stored via `pydantic.SecretStr`, stripped from `__repr__`, exceptions, `/health`, and logs |
| Clinical safety thresholds & danger-sign rules | Evaluated locally | `ClinicalSafetyLayer` & `MedicalBoundaryGuard` run deterministically inside Python regardless of LLM output |

---

## 4. Resilience & Error Classification

`OpenAICompatibleLLMProvider` uses `httpx.Client` with bounded retries (`max_retries <= 3`) restricted strictly to idempotent HTTP text completion calls on network errors, timeouts, `429`, and `5xx` responses:
- `ProviderTimeoutError` -> `llm_provider_timeout`
- `ProviderRateLimitError` -> `llm_provider_rate_limited`
- `ProviderAuthError` (`401`/`403`) -> `llm_provider_auth_error` (never retried; never exposes key or raw response body)
- `ProviderNetworkError` -> `llm_provider_network_error`
- `ProviderContextLengthError` -> `llm_provider_context_limit` (never retried)
- `ProviderResponseFormatError` -> `llm_provider_malformed_response`

All failures degrade cleanly to `status="provider_unavailable"` without crashing the API, fabricating tool success, or leaking stack traces.
