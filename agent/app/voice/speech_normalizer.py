"""Dedicated Markdown-to-speech normalization pipeline (Conversational AI 2.0).

Separates rich visual Markdown chat replies from clean, natural spoken text so TTS
never reads asterisks (`**`), hash symbols (`#`), code blocks, JSON blobs, raw URLs,
or UI-only metadata aloud, while preserving clinical numbers, dates, and terminology.
"""

from __future__ import annotations

import re

_FENCED_CODE_BLOCK_RE = re.compile(r"```[\s\S]*?```", re.MULTILINE)
_INLINE_CODE_RE = re.compile(r"`([^`]+)`")
_MARKDOWN_LINK_RE = re.compile(r"\[([^\]]+)\]\((?:https?://|/)[^\)]+\)")
_RAW_URL_RE = re.compile(r"\bhttps?://[^\s<>()]+", re.IGNORECASE)
_JSON_OBJECT_RE = re.compile(r"\{\s*\"[^\"]+\"\s*:[\s\S]*?\}")
_HEADING_LINE_RE = re.compile(r"^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$")
_BULLET_LINE_RE = re.compile(r"^\s*(?:[-*+•]|(?:\d{1,2})[.)])\s+(.+?)\s*$")
_BLOCKQUOTE_RE = re.compile(r"^\s*>\s*")
_UI_METADATA_LINE_RE = re.compile(
    r"^\s*(?:verified read|ai response generated|awaiting confirmation|completed\s+[a-z_]+\.?)\s*$",
    re.IGNORECASE,
)
_BP_SLASH_RE = re.compile(r"\b(\d{2,3})\s*/\s*(\d{2,3})\b")
_MULTISPACE_RE = re.compile(r"[ \t]{2,}")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?।॥])\s+")

_SPOKEN_LONG_SUMMARY_NOTICE: dict[str, str] = {
    "en": "Full details are shown on your screen.",
    "kn": "ಪೂರ್ಣ ವಿವರಗಳು ನಿಮ್ಮ ಪರದೆಯ ಮೇಲೆ ತೋರಿಸಲಾಗಿದೆ.",
    "ml": "മുഴുവൻ വിവരങ്ങളും നിങ്ങളുടെ സ്ക്രീനിൽ നൽകിയിട്ടുണ്ട്.",
    "hi": "पूरा विवरण आपकी स्क्रीन पर दिखाया गया है।",
    "tcy": "Full details are shown on your screen.",
}


def _strip_emphasis_markers(text: str) -> str:
    """Remove bold/italic/strikethrough Markdown markers cleanly across Latin & Indic scripts."""
    out = re.sub(r"(\*\*|__)(.*?)\1", r"\2", text)
    # Use whitespace/punctuation boundaries so Indic combining vowel signs (Mn/Mc) don't block closing markers.
    out = re.sub(r"(?:^|(?<=[\s(\"'\[{]))(\*|_)(?!\s)(.+?)(?<!\s)\1(?=$|[\s.,:;!?)\]}\"'])", r"\2", out)
    out = re.sub(r"~~(.*?)~~", r"\1", out)
    # Remove any stray unpaired Markdown formatting characters
    out = out.replace("**", "").replace("__", "").replace("~~", "")
    out = re.sub(r"(?:^|\s)[*_]+(?=\s|$)", " ", out)
    out = re.sub(r"(?<=\S)[*_]+(?=\s|$|[.,:;!?])", "", out)
    out = re.sub(r"(?:^|\s)[*_]+(?=\S)", " ", out)
    return out


def normalize_for_speech(
    markdown_text: str,
    *,
    language_code: str = "en",
    speak_code_blocks: bool = False,
    max_spoken_sentences: int = 8,
) -> str:
    """Transform visual Markdown/structured reply text into smooth, readable spoken prose."""
    if not markdown_text or not markdown_text.strip():
        return ""

    working = markdown_text.replace("\r\n", "\n")

    if not speak_code_blocks:
        working = _FENCED_CODE_BLOCK_RE.sub(" ", working)
        working = _INLINE_CODE_RE.sub(r"\1", working)
    else:
        working = working.replace("```", " ")
        working = _INLINE_CODE_RE.sub(r"\1", working)

    # Convert Markdown links to spoken link text and strip bare web URLs
    working = _MARKDOWN_LINK_RE.sub(r"\1", working)
    working = _RAW_URL_RE.sub("", working)

    # Remove leaked raw JSON blocks
    working = _JSON_OBJECT_RE.sub(" ", working)

    spoken_lines: list[str] = []
    for raw_line in working.split("\n"):
        line = raw_line.strip()
        if not line:
            continue
        if re.fullmatch(r"[-*_]{3,}", line):
            continue
        if _UI_METADATA_LINE_RE.match(line):
            continue
        # Remove Markdown table separator rows cleanly
        if re.fullmatch(r"\|?(?:\s*:?-{2,}:?\s*\|)+\s*", line):
            continue

        line = _BLOCKQUOTE_RE.sub("", line)
        heading_match = _HEADING_LINE_RE.match(line)
        if heading_match:
            clean_head = _strip_emphasis_markers(heading_match.group(1)).strip().rstrip(":")
            if clean_head:
                if clean_head[-1] not in ".!?।॥":
                    clean_head = f"{clean_head}."
                spoken_lines.append(clean_head)
            continue

        bullet_match = _BULLET_LINE_RE.match(line)
        if bullet_match:
            clean_item = _strip_emphasis_markers(bullet_match.group(1)).strip()
            clean_item = clean_item.replace(" | ", ", ").replace("|", ", ")
            if clean_item:
                if clean_item[-1] not in ".!?।॥":
                    clean_item = f"{clean_item}."
                spoken_lines.append(clean_item)
            continue

        # Regular prose or pipe-delimited table row
        if line.startswith("|") and line.endswith("|"):
            cells = [c.strip() for c in line.strip("|").split("|") if c.strip()]
            line = ", ".join(cells)

        cleaned = _strip_emphasis_markers(line).strip()
        cleaned = cleaned.replace("·", ", ").replace("—", ", ")
        if cleaned:
            if cleaned[-1] not in ".!?।॥":
                cleaned = f"{cleaned}."
            spoken_lines.append(cleaned)

    joined = " ".join(spoken_lines)
    # Pronounce BP ratios clearly without modifying ISO dates (YYYY-MM-DD uses hyphens)
    joined = _BP_SLASH_RE.sub(r"\1 over \2", joined)
    joined = _MULTISPACE_RE.sub(" ", joined).strip()
    # Clean accidental doubled punctuation like ",." or ".."
    joined = re.sub(r"\s+([,.!?])", r"\1", joined)
    joined = re.sub(r",\s*\.", ".", joined)
    joined = re.sub(r"\.{2,}", ".", joined)

    if max_spoken_sentences > 0:
        sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(joined) if s.strip()]
        if len(sentences) > max_spoken_sentences:
            notice = _SPOKEN_LONG_SUMMARY_NOTICE.get(
                (language_code or "en").strip().lower(),
                _SPOKEN_LONG_SUMMARY_NOTICE["en"],
            )
            joined = " ".join(sentences[:max_spoken_sentences]) + f" {notice}"

    return joined.strip()
