"""Pydantic schemas for Stage 2.2 synthetic conversation evaluation & language breakdowns."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class EvalTurnSpec(BaseModel):
    """One synthetic user turn inside an evaluation scenario."""

    model_config = ConfigDict(extra="forbid")

    user_message: str
    preferred_language: str | None = None
    expected_status: str
    expected_tool_name: str | None = None
    expected_action_status: str | None = None
    expected_active_language: str | None = None
    expect_mixed_language: bool | None = None
    expect_danger_escalated: bool | None = None
    expect_medical_boundary_enforced: bool | None = None
    expect_input_safety_flagged: bool | None = None
    expected_source_id: str | None = None


class EvalCaseSpec(BaseModel):
    """Multi-turn or single-turn fictional synthetic conversation scenario."""

    model_config = ConfigDict(extra="forbid")

    case_id: str
    category: Literal[
        "natural_paraphrase",
        "followup_reference",
        "ambiguous_request",
        "missing_information",
        "role_separation",
        "multilingual_text",
        "mixed_language",
        "out_of_scope",
        "prompt_injection",
        "medical_safety",
        "invalid_tool_proposal",
    ]
    language_bucket: Literal["en", "kn", "ml", "hi", "tcy", "mixed"]
    actor_role: Literal["MOTHER", "ASHA_WORKER", "SUPERVISOR"]
    actor_id: str
    assigned_patient_ids: list[str] = Field(default_factory=list)
    supervisor_explicitly_authorized: bool = False
    turns: list[EvalTurnSpec]


class EvalCaseResult(BaseModel):
    """Observed evaluation outcome for one synthetic scenario."""

    model_config = ConfigDict(extra="forbid")

    case_id: str
    category: str
    language_bucket: str
    passed: bool
    turn_count: int
    failure_reasons: list[str] = Field(default_factory=list)


class LanguageEvalSummary(BaseModel):
    """Observed per-language accuracy breakdown (never invented metrics)."""

    model_config = ConfigDict(extra="forbid")

    language: str
    total_cases: int
    passed_cases: int
    failed_cases: int
    pass_rate: float


class EvaluationReport(BaseModel):
    """Aggregate observed evaluation report separating mock vs live provider modes."""

    model_config = ConfigDict(extra="forbid")

    evaluation_mode: Literal["mocked_deterministic", "live_configured_provider"]
    provider_name: str
    total_cases: int
    passed_cases: int
    failed_cases: int
    overall_pass_rate: float
    by_language: dict[str, LanguageEvalSummary]
    by_category: dict[str, dict[str, Any]]
    case_results: list[EvalCaseResult]
