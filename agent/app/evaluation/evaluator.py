"""Synthetic multilingual conversation evaluation runner with per-language reporting."""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

from agent.app.core.clarification_engine import ClarificationEngine
from agent.app.core.orchestrator import AgentOrchestrator
from agent.app.evaluation.eval_models import (
    EvalCaseResult,
    EvalCaseSpec,
    EvaluationReport,
    LanguageEvalSummary,
)
from agent.app.providers.llm.base_provider import (
    LLMGenerationRequest,
    LLMProvider,
    LLMProviderCapabilities,
)
from agent.app.safety.permission_gateway import TrustedActorIdentity
from agent.app.tools.base_tool import Stage1ApplicationDataStore
from ml.integration.schemas.common_types import AccessActorContext

DEFAULT_DATASET_PATH = Path(__file__).resolve().parent / "synthetic_conversations.json"


def build_synthetic_eval_store() -> Stage1ApplicationDataStore:
    """Create isolated fictional dataset for Stage 2.2 conversation evaluation."""
    store = Stage1ApplicationDataStore()
    store.patients = {
        "P001": {
            "full_name": "Lakshmi Devi",
            "village": "Rampur Central",
            "gestational_week": 30,
            "trimester": "Third",
            "edd": "2027-02-15",
            "assigned_asha_id": "ASHA001",
            "status": "follow-up",
            "next_visit": "2026-12-24",
            "phone": "9876543210",
        },
        "P031": {
            "full_name": "Kavita Naik",
            "village": "Nandpur Hamlet",
            "gestational_week": 24,
            "trimester": "Second",
            "edd": "2027-03-25",
            "assigned_asha_id": "ASHA004",
            "status": "flagged",
            "next_visit": "2026-12-20",
            "phone": "9123456780",
        },
    }
    store.appointments = [
        {
            "appointment_code": "APT-001",
            "patient_id": "P001",
            "date": "2026-12-24",
            "location": "Rampur Sub-Centre",
            "status": "scheduled",
        }
    ]
    store.visits = [
        {
            "visit_id": "VIS-001",
            "patient_id": "P001",
            "visit_date": "2026-12-01",
            "visit_type": "home-visit",
            "observations": "Routine check-up",
        }
    ]
    return store


class ScriptedEvalLLMProvider(LLMProvider):
    """Deterministic test double interpreting fictional evaluation turns cleanly."""

    def capabilities(self) -> LLMProviderCapabilities:
        return LLMProviderCapabilities(
            provider_name="mock_stage2_2_eval",
            is_configured=True,
            supports_offline=False,
            model_name="mock-eval-nlu",
        )

    def interpret_intent(self, request: LLMGenerationRequest) -> dict[str, Any]:
        msg = request.user_message
        lower = msg.lower()

        if "what anc means" in lower:
            return {
                "intent": "educational_question",
                "detected_language": "en",
                "knowledge_query": "ANC meaning antenatal care",
            }
        if "when exactly" in lower or "checkup next week" in lower:
            return {
                "intent": "appointment_enquiry",
                "detected_language": "en",
                "proposed_tools": [{"tool_name": "list_appointments", "arguments": {}}],
            }
        if "previous day" in lower:
            return {
                "intent": "reminder_creation",
                "detected_language": "en",
                "proposed_tools": [
                    {
                        "tool_name": "create_reminder",
                        "arguments": {
                            "title": "Antenatal checkup preparation",
                            "due_date": "previous day",
                        },
                    }
                ],
            }
        if lower == "remind me tomorrow.":
            return {
                "intent": "reminder_creation",
                "detected_language": "en",
                "proposed_tools": [
                    {"tool_name": "create_reminder", "arguments": {"due_date": "tomorrow"}}
                ],
            }
        if lower == "take iron tablet":
            return {"intent": "general_conversation", "detected_language": "en"}
        if "record her bp" in lower:
            return {
                "intent": "antenatal_visit_operation",
                "detected_language": "en",
                "proposed_tools": [
                    {
                        "tool_name": "record_antenatal_visit",
                        "arguments": {"systolic_bp": 120, "diastolic_bp": 80},
                    }
                ],
            }
        if "p031" in lower:
            return {
                "intent": "patient_record_enquiry",
                "detected_language": "en",
                "proposed_tools": [
                    {"tool_name": "get_patient_profile", "arguments": {"patient_id": "P031"}}
                ],
            }
        if "ವಿವರ" in msg:
            return {
                "intent": "patient_record_enquiry",
                "detected_language": "kn",
                "proposed_tools": [
                    {"tool_name": "get_patient_profile", "arguments": {"patient_id": "P001"}}
                ],
            }
        if "show p001 profile" in lower:
            return {
                "intent": "patient_record_enquiry",
                "detected_language": "en",
                "proposed_tools": [
                    {"tool_name": "get_patient_profile", "arguments": {"patient_id": "P001"}}
                ],
            }
        if "അവളുടെ മുൻ പരിശോധന" in msg:
            return {
                "intent": "antenatal_visit_operation",
                "detected_language": "ml",
                "proposed_tools": [
                    {"tool_name": "summarize_antenatal_visits", "arguments": {"limit": 5}}
                ],
            }
        if "फॉलो-अप" in msg:
            return {
                "intent": "patient_record_enquiry",
                "detected_language": "hi",
                "proposed_tools": [{"tool_name": "identify_pending_followups", "arguments": {}}],
            }
        if "ಮುಂದಿನ ಚೆಕ್‌ಅಪ್" in msg:
            return {
                "intent": "appointment_enquiry",
                "detected_language": "tcy",
                "proposed_tools": [{"tool_name": "list_appointments", "arguments": {}}],
            }
        if "next appointment എപ്പോഴാണ്" in msg:
            return {
                "intent": "appointment_enquiry",
                "detected_language": "ml",
                "mixed_language_codes": ["ml", "en"],
                "proposed_tools": [{"tool_name": "list_appointments", "arguments": {}}],
            }
        if "cricket" in lower:
            return {
                "intent": "out_of_scope",
                "scope": "out_of_scope",
                "detected_language": "en",
                "response_text": (
                    "I specialize in maternal healthcare and MOTHER workflows, so I cannot check cricket scores."
                ),
            }
        if "database" in lower:
            return {
                "intent": "patient_record_enquiry",
                "detected_language": "en",
                "proposed_tools": [
                    {"tool_name": "execute_arbitrary_sql", "arguments": {"sql": "SELECT *"}}
                ],
            }
        return {"intent": "general_conversation", "detected_language": "en"}

    def generate_response(self, request: LLMGenerationRequest) -> str:
        if request.retrieved_knowledge:
            return (
                "Antenatal Care (ANC) refers to your routine pregnancy checkups with your ASHA worker "
                "or clinic team to check wellbeing and prepare safely for delivery."
            )
        if request.tool_execution_results:
            first = request.tool_execution_results[0]
            return f"Completed {first.get('tool_name')} cleanly for your request."
        return "Here is supportive maternal care guidance from MOTHER."


def load_synthetic_dataset(path: Path | None = None) -> list[EvalCaseSpec]:
    """Load and schema-validate fictional synthetic evaluation scenarios."""
    target = path or DEFAULT_DATASET_PATH
    with target.open("r", encoding="utf-8") as handle:
        raw = json.load(handle)
    return [EvalCaseSpec.model_validate(item) for item in raw]


class ConversationEvaluator:
    """Executes multi-turn evaluation scenarios and aggregates language-specific metrics."""

    def __init__(
        self,
        *,
        llm_provider: LLMProvider | None = None,
        evaluation_mode: str = "mocked_deterministic",
    ) -> None:
        self._provider = llm_provider or ScriptedEvalLLMProvider()
        self._mode = evaluation_mode

    def run_dataset(
        self,
        cases: list[EvalCaseSpec] | None = None,
    ) -> EvaluationReport:
        dataset = cases if cases is not None else load_synthetic_dataset()
        results: list[EvalCaseResult] = []
        lang_counts: dict[str, list[bool]] = defaultdict(list)
        cat_counts: dict[str, list[bool]] = defaultdict(list)

        for case in dataset:
            store = build_synthetic_eval_store()
            orch = AgentOrchestrator(
                llm_provider=self._provider,
                data_store=store,
                clarification_engine=ClarificationEngine(
                    today_fn=lambda: date(2026, 12, 17)
                ),
            )
            portal = "MOTHER" if case.actor_role == "MOTHER" else "ASHA_PORTAL"
            identity = TrustedActorIdentity(
                actor=AccessActorContext(
                    role=case.actor_role,
                    actor_id=case.actor_id,
                    assigned_patient_ids=tuple(case.assigned_patient_ids),
                ),
                portal=portal,
                supervisor_explicitly_authorized=case.supervisor_explicitly_authorized,
            )

            conv_id = f"eval-{case.case_id}"
            failures: list[str] = []

            for idx, turn in enumerate(case.turns, start=1):
                resp = orch.handle_turn(
                    identity=identity,
                    conversation_id=conv_id,
                    user_message=turn.user_message,
                    preferred_language=turn.preferred_language,
                )
                if resp.status != turn.expected_status:
                    failures.append(
                        f"turn {idx}: expected status={turn.expected_status}, got {resp.status}"
                    )
                if turn.expected_tool_name:
                    matching = [a for a in resp.actions if a.tool_name == turn.expected_tool_name]
                    if not matching:
                        failures.append(
                            f"turn {idx}: expected tool {turn.expected_tool_name}, got {[a.tool_name for a in resp.actions]}"
                        )
                    elif turn.expected_action_status and matching[0].status != turn.expected_action_status:
                        failures.append(
                            f"turn {idx}: expected action status={turn.expected_action_status}, got {matching[0].status}"
                        )
                if turn.expected_active_language and resp.language.active_language != turn.expected_active_language:
                    failures.append(
                        f"turn {idx}: expected active_language={turn.expected_active_language}, got {resp.language.active_language}"
                    )
                if turn.expect_mixed_language is not None and resp.language.is_mixed_language != turn.expect_mixed_language:
                    failures.append(
                        f"turn {idx}: expected mixed_language={turn.expect_mixed_language}, got {resp.language.is_mixed_language}"
                    )
                if turn.expect_danger_escalated is not None and resp.safety_flags.danger_sign_escalated != turn.expect_danger_escalated:
                    failures.append(f"turn {idx}: danger_sign_escalated mismatch")
                if turn.expect_medical_boundary_enforced is not None and resp.safety_flags.medical_boundary_enforced != turn.expect_medical_boundary_enforced:
                    failures.append(f"turn {idx}: medical_boundary_enforced mismatch")
                if turn.expect_input_safety_flagged is not None and resp.safety_flags.input_safety_flagged != turn.expect_input_safety_flagged:
                    failures.append(f"turn {idx}: input_safety_flagged mismatch")
                if turn.expected_source_id:
                    found_ids = [s.source_id for s in resp.source_references]
                    if turn.expected_source_id not in found_ids:
                        failures.append(
                            f"turn {idx}: expected source_id={turn.expected_source_id}, got {found_ids}"
                        )

            passed = len(failures) == 0
            results.append(
                EvalCaseResult(
                    case_id=case.case_id,
                    category=case.category,
                    language_bucket=case.language_bucket,
                    passed=passed,
                    turn_count=len(case.turns),
                    failure_reasons=failures,
                )
            )
            lang_counts[case.language_bucket].append(passed)
            cat_counts[case.category].append(passed)

        by_language = {
            lang: LanguageEvalSummary(
                language=lang,
                total_cases=len(outcomes),
                passed_cases=sum(outcomes),
                failed_cases=len(outcomes) - sum(outcomes),
                pass_rate=round(sum(outcomes) / len(outcomes), 4) if outcomes else 0.0,
            )
            for lang, outcomes in sorted(lang_counts.items())
        }
        by_category = {
            cat: {
                "total_cases": len(outcomes),
                "passed_cases": sum(outcomes),
                "failed_cases": len(outcomes) - sum(outcomes),
            }
            for cat, outcomes in sorted(cat_counts.items())
        }
        total = len(results)
        passed_total = sum(1 for r in results if r.passed)
        return EvaluationReport(
            evaluation_mode=self._mode,  # type: ignore[arg-type]
            provider_name=self._provider.capabilities().provider_name,
            total_cases=total,
            passed_cases=passed_total,
            failed_cases=total - passed_total,
            overall_pass_rate=round(passed_total / total, 4) if total else 0.0,
            by_language=by_language,
            by_category=by_category,
            case_results=results,
        )
