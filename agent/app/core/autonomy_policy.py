"""Policy engine enforcing layered autonomy classes before tool execution."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from agent.app.core.intent_models import ActionClass

PolicyDecisionType = Literal[
    "AUTO_EXECUTE",
    "REQUIRES_CONFIRMATION",
    "BLOCKED",
]


@dataclass(frozen=True)
class AutonomyDecision:
    """Explicit authorization & confirmation verdict for a proposed tool call."""

    decision: PolicyDecisionType
    action_class: ActionClass
    reason: str


class AutonomyPolicyEngine:
    """Evaluates action classifications and prevents unconfirmed sensitive/external actions."""

    def evaluate(
        self,
        *,
        action_class: ActionClass,
        tool_requires_confirmation: bool,
        has_valid_confirmation: bool,
        is_prohibited_intent: bool = False,
    ) -> AutonomyDecision:
        """Determine whether an approved tool may run automatically, wait, or block."""
        if is_prohibited_intent or action_class == "PROHIBITED":
            return AutonomyDecision(
                decision="BLOCKED",
                action_class="PROHIBITED",
                reason=(
                    "Action is classified as PROHIBITED (e.g., diagnosis, prescribing, "
                    "arbitrary database operation, or unauthorized privilege action)."
                ),
            )

        if action_class == "READ":
            if tool_requires_confirmation and not has_valid_confirmation:
                return AutonomyDecision(
                    decision="REQUIRES_CONFIRMATION",
                    action_class=action_class,
                    reason="Tool metadata requires explicit user confirmation.",
                )
            return AutonomyDecision(
                decision="AUTO_EXECUTE",
                action_class=action_class,
                reason="Approved read-only query permitted after authorization check.",
            )

        if action_class == "LOW_RISK_WRITE":
            if tool_requires_confirmation and not has_valid_confirmation:
                return AutonomyDecision(
                    decision="REQUIRES_CONFIRMATION",
                    action_class=action_class,
                    reason="Low-risk write flagged for confirmation.",
                )
            return AutonomyDecision(
                decision="AUTO_EXECUTE",
                action_class=action_class,
                reason="Reversible low-risk write permitted automatically when unambiguous.",
            )

        if action_class in ("SENSITIVE_WRITE", "EXTERNAL_ACTION"):
            if has_valid_confirmation:
                return AutonomyDecision(
                    decision="AUTO_EXECUTE",
                    action_class=action_class,
                    reason="Explicit verified confirmation provided for sensitive/external action.",
                )
            return AutonomyDecision(
                decision="REQUIRES_CONFIRMATION",
                action_class=action_class,
                reason=(
                    f"{action_class} operations require explicit user confirmation before execution."
                ),
            )

        return AutonomyDecision(
            decision="BLOCKED",
            action_class="PROHIBITED",
            reason=f"Unsupported action classification '{action_class}'.",
        )
