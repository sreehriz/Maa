# MOTHER — Stage 2.1 LLM Provider Setup & Selection Guide

**Current Repository Default State:** `provider_not_configured` (`MOTHER_LLM_PROVIDER=unconfigured`). No API keys or `.env` secrets are stored in the repository, and no live external API calls are made unless an operator explicitly sets server-side environment variables.

---

## 1. Provider Selection Recommendation

| Provider / Runtime | Conversational Quality | Structured JSON & Tool Proposals | `en` / `kn` / `ml` / `hi` Support | `tcy` (Tulu) Text Support | Latency & Reliability | Cost | Privacy / Data Handling | Swap Ease |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Gemini (`gemini-2.5-flash`) — Recommended** | High; strong clinical communication tone | Strong (`response_format=json_object` + OpenAI-compat REST) | Strong native script support across `en`, `kn`, `ml`, `hi` | Best-effort via Kannada/Latin script; **not clinically/linguistically verified** | Fast (<1–2s typical) | Free dev tier; very low pay-as-you-go token cost | Cloud API; redacted prompts only (`_SENSITIVE_LLM_KEYS` stripped) | Trivial via `OpenAICompatibleLLMProvider` |
| **OpenAI (`gpt-4o-mini`)** | High | Very strong JSON & schema adherence | Strong `en`/`hi`; moderate `kn`/`ml` efficiency | Limited; relies on Romanized/Kannada hints | Low latency | Moderate per-token cost; no free tier | Cloud API; TLS + redacted prompt envelope | Trivial (`MOTHER_LLM_PROVIDER=openai`) |
| **Groq (`llama-3.3-70b-versatile`)** | Good general dialogue | Good JSON mode | Good `en`/`hi`; weaker Indic script fluency for `kn`/`ml` | Very limited | Extremely fast inference | Free dev quota / low paid cost | Cloud API; redacted prompts only | Trivial (`MOTHER_LLM_PROVIDER=groq`) |
| **Local Ollama (`llama3.2` / Indic fine-tunes)** | Moderate (model-size dependent) | Good with prompt/JSON mode | Variable; weak `kn`/`ml` on small 3B–8B weights | Very limited without dedicated fine-tuning | Hardware-dependent | $0 cloud token cost (requires local CPU/GPU) | Highest (localhost loopback only, `supports_offline=True`) | Trivial (`MOTHER_LLM_PROVIDER=ollama`) |

**Recommendation:** Use **`gemini`** (`gemini-2.5-flash`) as MOTHER's first cloud LLM provider for pilots because it offers the strongest balance of Kannada (`kn`), Malayalam (`ml`), Hindi (`hi`), and English (`en`) text fluency, structured JSON reliability, low latency, and free/low development cost while preserving full vendor independence through the OpenAI-compatible HTTP adapter.

---

## 2. Environment Variables (`agent/.env.example`)

Copy [agent/.env.example](.env.example) for server-side configuration only. **Never commit `.env` files** and **never prefix backend LLM variables with `VITE_`** (which would bundle credentials into client browser JavaScript).

| Variable | Default / Example | Required | Purpose |
| :--- | :--- | :--- | :--- |
| `MOTHER_LLM_PROVIDER` | `unconfigured` (`gemini`, `openai`, `groq`, `openai_compatible`, `ollama`) | No (defaults safely to unconfigured) | Selects adapter via `create_llm_provider_from_env()` |
| `MOTHER_LLM_MODEL` | `gemini-2.5-flash` | Required only for `openai_compatible`; optional override otherwise | Model identifier passed in completion body |
| `MOTHER_LLM_BASE_URL` | Blank (uses preset HTTPS URL) | Required for `openai_compatible` | Must be `https://` remotely (`http://` allowed strictly for loopback `127.0.0.1` / `localhost`) |
| `MOTHER_LLM_API_KEY` | Blank (falls back to `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`) | Mandatory for remote providers | Bearer credential kept strictly server-side (`SecretStr`) |
| `MOTHER_LLM_TIMEOUT_SECONDS` | `20` (`1.0`–`120.0`) | No | HTTP request timeout per call |
| `MOTHER_LLM_MAX_RETRIES` | `1` (`0`–`3`) | No | Bounded retries on `429`/`5xx`/timeouts for read-only LLM text calls |
| `MOTHER_LLM_TEMPERATURE` | `0.15` (`0.0`–`1.0`) | No | Low temperature for predictable structured JSON intent extraction |
| `MOTHER_LLM_MAX_TOKENS` | `700` (`128`–`4096`) | No | Output token cap |
| `MOTHER_LLM_LIVE_TEST_ENABLED` | `false` | No | Explicitly enables optional live smoke test |

---

## 3. Running & Testing

### Install Server Dependencies
```powershell
python -m pip install -r agent/requirements.txt
```

### Run Offline Unit & API Tests (Zero API Keys Required)
```powershell
python -m unittest discover -s agent/tests -v
```
All 34 unit tests (`test_agent_stage1.py` + `test_agent_stage2_1_llm.py`) use `httpx.MockTransport` and mocked `LLMProvider` doubles—no paid calls or internet access occur.

### Optional Live Smoke Test (Explicit Opt-In Only)
```powershell
$env:MOTHER_LLM_PROVIDER = "gemini"
$env:GEMINI_API_KEY = "<your-server-side-key>"
$env:MOTHER_LLM_LIVE_TEST_ENABLED = "true"
python -m unittest agent.tests.test_agent_stage2_1_llm.TestStage21RealLLMIntegration.test_optional_live_provider_smoke -v
```

### Run the FastAPI Assistant Contract Server
```powershell
python -m uvicorn agent.app.main:app --host 127.0.0.1 --port 8010
```
- When `MOTHER_LLM_PROVIDER` is unset/`unconfigured`, `GET /api/assistant/health` returns `"status": "provider_not_configured"` and `/api/assistant/message` cleanly degrades to `"provider_unavailable"` while pre-LLM obstetric danger signs still escalate immediately.

---

## 4. Known Provider, Privacy & Language Limitations
1. **Cloud Offline Dependency:** Remote cloud providers (`gemini`, `openai`, `groq`) cannot operate offline (`supports_offline=False`). Only a verified local loopback endpoint (`ollama`) sets `supports_offline=True`.
2. **Tulu (`tcy`) Support Caveat:** Tulu lacks a standardized Unicode script block and typically appears in Kannada script (`ತುಳು`) or Romanized transliteration. Real clinical/community evaluation is required before claiming reliable Tulu coverage.
3. **Cloud Data Processing:** Sending natural-language chat turns to a third-party cloud LLM transmits the user message and redacted context (`patient_ref`, tool metadata, minimized action results) to that vendor. Production healthcare deployments must execute appropriate BAAs / DPAs or use zero-retention/self-hosted inference.
4. **No Speech / UI Yet:** Stage 2.1 connects structured text NLU and reply generation only; STT, TTS, Dexie live sync, and React chat UI remain deferred to later Stage 2 milestones.
