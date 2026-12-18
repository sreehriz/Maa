"""Base contracts and Stage 1 scoped data store for registered agent tools."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Type

from pydantic import BaseModel

from agent.app.core.intent_models import ActionClass
from agent.app.safety.permission_gateway import TrustedActorIdentity


@dataclass
class Stage1ApplicationDataStore:
    """In-memory Stage 1 operational store representing approved domain entities.

    Real clinic persistence remains in Dexie/IndexedDB on the client until Stage 2.
    """

    patients: dict[str, dict[str, Any]] = field(default_factory=dict)
    appointments: list[dict[str, Any]] = field(default_factory=list)
    visits: list[dict[str, Any]] = field(default_factory=list)
    reminders: list[dict[str, Any]] = field(default_factory=list)
    asha_connections: list[dict[str, Any]] = field(default_factory=list)
    escalations: list[dict[str, Any]] = field(default_factory=list)
    referrals: list[dict[str, Any]] = field(default_factory=list)


@dataclass(frozen=True)
class ToolExecutionContext:
    """Trusted runtime context injected by AgentOrchestrator (never LLM-supplied)."""

    identity: TrustedActorIdentity
    resolved_patient_id: str | None
    data_store: Stage1ApplicationDataStore
    data_adapter: Any | None = None
    ml_bridge: Any | None = None

    def resolve_adapter(self) -> Any:
        """Return active ApplicationDataAdapter (falling back to InMemory adapter)."""
        if self.data_adapter is not None:
            return self.data_adapter
        from agent.app.data.in_memory_adapter import InMemoryApplicationDataAdapter

        return InMemoryApplicationDataAdapter(self.data_store)


@dataclass(frozen=True)
class ToolSpecification:
    """Formal declaration enforced by ToolRegistry and AutonomyPolicyEngine."""

    name: str
    description: str
    allowed_roles: tuple[str, ...]
    input_schema: Type[BaseModel]
    output_schema: Type[BaseModel]
    action_class: ActionClass
    permission_requirements: str
    confirmation_required: bool
    validation_rules: tuple[str, ...]
    audit_requirements: str

    def to_llm_descriptor(self) -> dict[str, Any]:
        """Expose safe schema descriptor (without internal server state) to LLM provider."""
        return {
            "name": self.name,
            "description": self.description,
            "action_class": self.action_class,
            "confirmation_required": self.confirmation_required,
            "input_schema": self.input_schema.model_json_schema(),
        }


class BaseTool(ABC):
    """Abstract base class implemented by all registered MOTHER tools."""

    spec: ToolSpecification

    @abstractmethod
    def run(
        self,
        validated_input: BaseModel,
        context: ToolExecutionContext,
    ) -> BaseModel:
        """Execute validated tool action strictly within authorized context."""
