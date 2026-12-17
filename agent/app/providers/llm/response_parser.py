"""Safe parsing and schema validation for raw LLM text and structured JSON responses."""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import ValidationError

from agent.app.core.intent_models import StructuredIntent
from agent.app.providers.llm.base_provider import ProviderResponseFormatError

_FENCED_JSON_RE = re.compile(
    r"^\s*```(?:json)?\s*\n?(.*?)\n?\s*```\s*$",
    re.DOTALL | re.IGNORECASE,
)


def extract_json_object(raw_text: str) -> dict[str, Any]:
    """Extract and parse a JSON object cleanly from an LLM response without eval()."""
    if not isinstance(raw_text, str) or not raw_text.strip():
        raise ProviderResponseFormatError("LLM returned an empty structured intent response.")

    candidate = raw_text.strip()
    fence_match = _FENCED_JSON_RE.match(candidate)
    if fence_match:
        candidate = fence_match.group(1).strip()

    try:
        parsed = json.loads(candidate)
        if isinstance(parsed, dict):
            return parsed
        raise ProviderResponseFormatError(
            "LLM structured intent response must be a JSON object."
        )
    except json.JSONDecodeError:
        pass

    # Bounded fallback: locate the first valid JSON object inside surrounding prose.
    decoder = json.JSONDecoder()
    for idx, ch in enumerate(candidate):
        if ch != "{":
            continue
        try:
            obj, _end_idx = decoder.raw_decode(candidate[idx:])
            if isinstance(obj, dict):
                return obj
        except json.JSONDecodeError:
            continue

    raise ProviderResponseFormatError(
        "LLM response did not contain a valid JSON object matching StructuredIntent."
    )


def parse_and_validate_structured_intent(raw_text: str) -> StructuredIntent:
    """Parse raw LLM output and enforce strict Pydantic v2 StructuredIntent validation."""
    payload = extract_json_object(raw_text)

    # Normalize benign null/missing collection fields while leaving unknown extras strict.
    normalized = dict(payload)
    for list_field in (
        "mixed_language_codes",
        "proposed_tools",
        "potential_danger_signs",
    ):
        if list_field in normalized and normalized[list_field] is None:
            normalized[list_field] = []

    try:
        return StructuredIntent.model_validate(normalized)
    except ValidationError as exc:
        raise ProviderResponseFormatError(
            f"LLM output failed StructuredIntent schema validation: {exc.errors()[0].get('msg', 'invalid schema')}"
        ) from exc


def sanitize_generated_reply(raw_text: str) -> str:
    """Clean conversational reply text returned by generate_response()."""
    if not isinstance(raw_text, str) or not raw_text.strip():
        raise ProviderResponseFormatError("LLM returned an empty conversational reply.")

    cleaned = raw_text.strip()
    # Strip accidental outer markdown code block if a model wrapped plain text.
    fence_match = re.match(r"^\s*```(?:text|markdown)?\s*\n?(.*?)\n?\s*```\s*$", cleaned, re.DOTALL | re.I)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    if not cleaned:
        raise ProviderResponseFormatError("LLM conversational reply was blank after sanitization.")
    return cleaned
