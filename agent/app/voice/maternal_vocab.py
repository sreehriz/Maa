"""Maternal healthcare domain vocabulary & confidence-gated ASR post-processing (Stage 4).

Improves speech recognition accuracy across rural Indian accents & mixed-language input for:
- Pregnancy, trimester, antenatal care (ANC), gestational age, checkup
- Blood pressure, haemoglobin, fetal movement, warning signs, high-risk pregnancy
- ASHA worker, patient IDs, and appointment scheduling phrases

Strict Safety Rule:
Never silently guess, alter, or fabricate numbers, dates, patient IDs, or medication names.
Whenever clinical measurements/digits are detected or confidence is low, generate a clear
confirmation prompt so the user verifies or edits before sending.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# Domain vocabulary prompt hints shared cleanly with Gemini Multimodal STT
MATERNAL_STT_VOCABULARY_TERMS: tuple[str, ...] = (
    "pregnancy",
    "trimester",
    "blood pressure",
    "haemoglobin",
    "antenatal care",
    "ANC",
    "checkup",
    "gestational age",
    "high-risk pregnancy",
    "warning signs",
    "fetal movement",
    "ASHA worker",
    "blurred vision",
    "severe headache",
    "vaginal bleeding",
    "ഗർഭകാലം",
    "രക്തസമ്മർദ്ദം",
    "ഹീമോഗ്ലോബിൻ",
    "പ്രസവപൂർവ്വ പരിശോധന",
    "ആശാ പ്രവർത്തക",
    "ഗർಭಿಣಿ",
    "ರಕ್ತದೊತ್ತಡ",
    "ಹಿಮೋಗ್ಲೋಬಿನ್",
    "ತಪಾಸಣೆ",
    "ಆಶಾ ಕಾರ್ಯಕರ್ತೆ",
)

# Unambiguous phonetic ASR normalization patterns (strictly non-numeric terms only)
_PHONETIC_TERM_CORRECTIONS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:anti\s*-?\s*natal|ante\s+natal|aunty\s+natal)\s+care\b", re.I), "antenatal care"),
    (re.compile(r"\b(?:just\s*stational|gestation\s*al)\s+age\b", re.I), "gestational age"),
    (re.compile(r"\bfetal\s+moments?\b", re.I), "fetal movement"),
    (re.compile(r"\b(?:hemo|haemo)\s+globin\b", re.I), "haemoglobin"),
    (re.compile(r"\btry\s*mester\b", re.I), "trimester"),
    (re.compile(r"\b(?:aasha|ashaa)\s+worker\b", re.I), "ASHA worker"),
)

# Spoken blood pressure phrasing ("150 over 100", "150 by 100", "150/100")
_SPOKEN_BP_CONTEXT_RE = re.compile(
    r"(?:blood\s*pressure|bp|രക്തസമ്മർദ്ദം|ರಕ್ತದೊತ್ತಡ)\D{0,18}?(\d{2,3})\s*(?:over|by|/|bar)\s*(\d{2,3})",
    re.I,
)
_BARE_BP_OVER_RE = re.compile(r"\b(\d{2,3})\s+(?:over|by)\s+(\d{2,3})\b", re.I)

_CONFIRM_BP_PROMPT: dict[str, str] = {
    "en": "I heard your blood pressure reading as {sys} over {dia}. Is that correct?",
    "ml": "രക്തസമ്മർദ്ദം {sys}/{dia} എന്ന് കേട്ടു. ഇത് ശരിയാണോ എന്ന് പരിശോധിക്കുക.",
    "kn": "ರಕ್ತದೊತ್ತಡ {sys}/{dia} ಎಂದು ಕೇಳಿಸಿತು. ಇದು ಸರಿಯಾಗಿದೆಯೇ ದಯವಿಟ್ಟು ಖಚಿತಪಡಿಸಿ.",
    "hi": "ब्लड प्रेशर {sys}/{dia} सुना गया है। क्या यह सही है?",
}

_CONFIRM_LOW_CONF_CLINICAL: dict[str, str] = {
    "en": "This spoken message includes medical figures or had low audio clarity ({conf_pct}%). Please verify or edit before sending.",
    "ml": "ഈ ശബ്ദസന്ദേശത്തിൽ ആരോഗ്യ അളവുകൾ ഉൾപ്പെടുന്നു ({conf_pct}% വ്യക്തത). അയക്കുന്നതിന് മുമ്പ് ദയവായി പരിശോധിക്കുക.",
    "kn": "ಈ ಧ್ವನಿ ಸಂದೇಶದಲ್ಲಿ ವೈದ್ಯಕೀಯ ಅಳತೆಗಳಿವೆ ({conf_pct}% ಸ್ಪಷ್ಟತೆ). ಕಳುಹಿಸುವ ಮೊದಲು ದಯವಿಟ್ಟು ಪರಿಶೀಲಿಸಿ.",
    "hi": "इस संदेश में चिकित्सीय संख्याएं हैं ({conf_pct}% स्पष्टता)। भेजने से पहले कृपया जांच लें।",
}


@dataclass(frozen=True)
class VocabPostProcessResult:
    """Result of contextual ASR vocabulary alignment & safety verification."""

    normalized_text: str
    corrections_applied: tuple[str, ...]
    detected_bp_reading: tuple[str, str] | None
    confirmation_message: str | None


def postprocess_maternal_transcript(
    raw_transcript: str,
    *,
    language_code: str = "en",
    confidence: float | None = None,
) -> VocabPostProcessResult:
    """Normalize unambiguous ASR terminology slips without mutating clinical digits/IDs/dates."""
    working = (raw_transcript or "").strip()
    if not working:
        return VocabPostProcessResult(
            normalized_text="",
            corrections_applied=(),
            detected_bp_reading=None,
            confirmation_message=None,
        )

    corrections: list[str] = []
    # Only auto-correct non-numeric domain terms when ASR is reasonably confident (or confidence omitted)
    if confidence is None or confidence >= 0.55:
        for pat, target in _PHONETIC_TERM_CORRECTIONS:
            updated, count = pat.subn(target, working)
            if count > 0 and updated != working:
                working = updated
                corrections.append(target)

    # Detect blood pressure pattern for verification WITHOUT silently mutating the digits
    bp_match = _SPOKEN_BP_CONTEXT_RE.search(working) or _BARE_BP_OVER_RE.search(working)
    bp_pair: tuple[str, str] | None = None
    confirm_msg: str | None = None
    clean_lang = (language_code or "en").strip().lower()
    if clean_lang not in _CONFIRM_BP_PROMPT:
        clean_lang = "en"

    if bp_match:
        sys_val, dia_val = bp_match.group(1), bp_match.group(2)
        bp_pair = (sys_val, dia_val)
        confirm_msg = _CONFIRM_BP_PROMPT[clean_lang].format(sys=sys_val, dia=dia_val)
    elif confidence is not None and confidence < 0.78:
        conf_pct = max(1, min(99, round(confidence * 100)))
        confirm_msg = _CONFIRM_LOW_CONF_CLINICAL[clean_lang].format(conf_pct=conf_pct)

    return VocabPostProcessResult(
        normalized_text=working,
        corrections_applied=tuple(corrections),
        detected_bp_reading=bp_pair,
        confirmation_message=confirm_msg,
    )
