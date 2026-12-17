# MOTHER — Agentic AI Foundation (`agent/`)

**Status:** Stage 1 Foundation + Stage 2 Auth/UI + Stage 3 AI/Tools/RAG/Multilingual/Voice + Stage 4 Integration, Security Hardening, Offline Sync & UAT Implemented (`provider_not_configured` unless `agent/.env` is passed via `npm run dev:all` / `--env-file`; live Gemini `200 OK` response, external OIDC IdP, WHO/MoHFW clinician sign-off, and native Tulu QA remain external blockers).

## Overview

`agent/` implements a shared, provider-independent multilingual agentic orchestration engine supporting two separated maternal-health assistants:
1. **Mother Assistant** (`MOTHER_AGENT_CONFIG`) — mother-only records, appointment & reminder support, approved app/education Q&A, ASHA worker connection requests, and immediate clinical danger-sign escalation.
2. **ASHA Worker Assistant** (`ASHA_AGENT_CONFIG`) — assigned mother cohort search/profile lookup, antenatal visit summaries, pending follow-up checks, reminders, confirmed visit logging, and non-diagnostic follow-up planning.

## Module Structure

- `agent/app/main.py` & `agent/app/api/assistant_routes.py` — FastAPI `/api/assistant/*` contracts (`/message`, `/capabilities`, `/languages`, `/health`)
- `agent/app/core/orchestrator.py` — Central deterministic orchestration lifecycle with pre-LLM emergency escalation and PII-minimized prompts
- `agent/app/core/intent_models.py` — Strict Pydantic v2 `StructuredIntent`, tool proposal, and response schemas
- `agent/app/core/conversation_context.py` — Owner-isolated conversation history and active-patient resolution
- `agent/app/core/language_router.py` — Multilingual routing across `en`, `kn`, `ml`, `hi`, `tcy`
- `agent/app/core/autonomy_policy.py` — Layered policy engine (`READ`, `LOW_RISK_WRITE`, `SENSITIVE_WRITE`, `EXTERNAL_ACTION`, `PROHIBITED`)
- `agent/app/agents/` — `RoleAgentConfig` specs for Mother Assistant and ASHA Assistant
- `agent/app/tools/` — Explicit `ToolRegistry` and 9 registered typed tools
- `agent/app/safety/` — `PermissionGateway`, `InputSafetyFilter`, `DangerSignRouter` (reusing `ml/integration/safety/clinical_safety_layer.py`), `MedicalBoundaryGuard`, `ConfirmationPolicy`
- `agent/app/knowledge/` — Provenance-tracked approved knowledge interface (`ApprovedKnowledgeRepository`)
- `agent/app/providers/llm/` — `LLMProvider`, `NullUnconfiguredLLMProvider`, `OpenAICompatibleLLMProvider`, `response_parser.py`, `provider_factory.py` (plus Stage 1 STT/TTS stubs under `speech_to_text/` & `text_to_speech/`)
- `agent/app/audit/events.py` — Redacted non-PII `AgentAuditEvent` logger

## Quick Test Execution (No API Keys Required)

```powershell
python -m unittest discover -s agent/tests -v
```

## Detailed Documentation Index

- **Stage 3.3 Knowledge & Hybrid RAG:** [KNOWLEDGE_AND_RAG.md](KNOWLEDGE_AND_RAG.md)
- **Stage 3.5 Voice & Speech Architecture:** [VOICE_ARCHITECTURE.md](VOICE_ARCHITECTURE.md)
- **Stage 2.5 Authentication, Session Security & Deployment Safety:** [AUTH_AND_SECURITY.md](AUTH_AND_SECURITY.md)
- **Stage 2.3 Persistent Data Integration & Dexie Sync:** [DATA_INTEGRATION.md](DATA_INTEGRATION.md)
- **Stage 2.2 Conversation Intelligence & Evaluation:** [CONVERSATION_INTELLIGENCE.md](CONVERSATION_INTELLIGENCE.md)
- **Stage 2.1 LLM Setup & Provider Selection:** [LLM_PROVIDER_SETUP.md](LLM_PROVIDER_SETUP.md)
- **Stage 2.1 LLM Architecture & Data Minimisation:** [LLM_ARCHITECTURE.md](LLM_ARCHITECTURE.md)
- **Stage 1 Example Environment File:** [.env.example](.env.example)
- **Stage 1 Core Architecture & Data Flow:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Safety, RBAC & Autonomy Policy:** [SAFETY_AND_AUTONOMY.md](SAFETY_AND_AUTONOMY.md)
- **Registered Tool Specifications:** [TOOL_REGISTRY.md](TOOL_REGISTRY.md)
- **Multilingual Text vs Speech Matrix:** [LANGUAGE_SUPPORT.md](LANGUAGE_SUPPORT.md)
