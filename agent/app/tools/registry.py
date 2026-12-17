"""Central tool registry rejecting unregistered tools and validating every I/O schema."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from agent.app.tools.base_tool import BaseTool, ToolExecutionContext


class UnregisteredToolError(ValueError):
    """Raised whenever an unregistered or unrecognized tool name is requested."""


class ToolRegistry:
    """Explicit registry of approved MOTHER assistant tools."""

    def __init__(self) -> None:
        self._tools: dict[str, BaseTool] = {}

    def register(self, tool: BaseTool) -> None:
        """Register an approved tool instance uniquely by spec.name."""
        name = tool.spec.name
        if name in self._tools:
            raise ValueError(f"Duplicate tool registration attempted for '{name}'.")
        self._tools[name] = tool

    def get(self, tool_name: str) -> BaseTool:
        """Return registered tool or raise UnregisteredToolError cleanly."""
        tool = self._tools.get(tool_name)
        if tool is None:
            raise UnregisteredToolError(
                f"Tool '{tool_name}' is not registered in the approved ToolRegistry."
            )
        return tool

    def list_tools(self) -> list[BaseTool]:
        """Return all registered tools."""
        return list(self._tools.values())

    def list_specs_for_role(
        self,
        role: str,
        *,
        allowed_tool_names: tuple[str, ...] | None = None,
    ) -> list[dict[str, Any]]:
        """Return sanitized tool descriptors filtered strictly by role and agent policy."""
        specs: list[dict[str, Any]] = []
        for tool in self._tools.values():
            if role not in tool.spec.allowed_roles:
                continue
            if allowed_tool_names is not None and tool.spec.name not in allowed_tool_names:
                continue
            specs.append(tool.spec.to_llm_descriptor())
        return specs

    def validate_input(self, tool_name: str, raw_arguments: dict[str, Any]) -> BaseModel:
        """Validate proposed tool arguments strictly against tool input_schema."""
        tool = self.get(tool_name)
        return tool.spec.input_schema.model_validate(raw_arguments)

    def execute(
        self,
        tool_name: str,
        validated_input: BaseModel,
        context: ToolExecutionContext,
    ) -> BaseModel:
        """Execute pre-validated tool and validate its output against output_schema."""
        tool = self.get(tool_name)
        raw_output = tool.run(validated_input, context)
        if not isinstance(raw_output, tool.spec.output_schema):
            return tool.spec.output_schema.model_validate(raw_output)
        return raw_output
