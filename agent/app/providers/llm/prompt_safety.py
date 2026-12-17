"""Stage 3.1 prompt safety, versioning, PII text redaction & bounded history compaction."""

from __future__ import annotations

import re
from typing import Any, Mapping, Sequence

SYSTEM_PROMPT_VERSION = "stage3.1-v1"

# Email addresses
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

# 12-digit Aadhaar patterns (with spaces or hyphens, avoiding ISO dates or decimals)
_AADHAAR_RE = re.compile(r"(?<!\d)\d{4}[\s-]\d{4}[\s-]\d{4}(?!\d)|\b\d{12}\b")

# Indian 10-digit mobile numbers (+91 optionally prefixed)
_PHONE_RE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)")

# Raw session / JWT / refresh bearer tokens
_TOKEN_RE = re.compile(r"\b(?:mref_[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?)\b")


def redact_pii_text(text: str) -> str:
    """Mask free-text phones, Aadhaar IDs, emails, and tokens before external LLM dispatch.

    Preserves short clinical measurements (e.g. 120/80, 98.6), dates (2026-12-20),
    gestational weeks, and non-PII domain identifiers (P001, ASHA001).
    """
    if not text:
        return ""
    cleaned = _TOKEN_RE.sub("[REDACTED_TOKEN]", text)
    cleaned = _EMAIL_RE.sub("[REDACTED_EMAIL]", cleaned)
    cleaned = _AADHAAR_RE.sub("[REDACTED_ID]", cleaned)
    cleaned = _PHONE_RE.sub("[REDACTED_PHONE]", cleaned)
    return cleaned


def compact_conversation_history(
    history: Sequence[Mapping[str, str]],
    *,
    max_recent: int = 8,
    max_chars: int = 2400,
) -> tuple[dict[str, str], ...]:
    """Keep recent turns redacted and summarize older turns when exceeding context budget."""
    if not history:
        return ()

    sanitized_all: list[dict[str, str]] = []
    for item in history:
        entry: dict[str, str] = {}
        for k, v in item.items():
            entry[str(k)] = redact_pii_text(str(v))
        sanitized_all.append(entry)

    # Trim into recent window and summarize spilled earlier turns safely
    recent = list(sanitized_all[-max_recent:])
    older = sanitized_all[: max(0, len(sanitized_all) - max_recent)]

    def _total_chars(items: list[dict[str, str]]) -> int:
        return sum(sum(len(str(k)) + len(str(v)) for k, v in d.items()) for d in items)

    while len(recent) > 2 and _total_chars(recent) > max_chars:
        older.append(recent.pop(0))

    if not older:
        return tuple(recent)

    intents = []
    for o in older:
        summary = o.get("summary") or o.get("text_summary") or ""
        if summary:
            intents.append(summary[:40])
    digest = ", ".join(intents[-5:]) if intents else "prior maternal portal dialogue"
    summary_entry = {
        "role": "system",
        "summary": f"Earlier context summary ({len(older)} turns omitted for budget): {digest}",
    }
    return tuple([summary_entry, *recent])
