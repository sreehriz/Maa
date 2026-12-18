"""Multilingual routing and capability reporting across English, Kannada, Malayalam, Hindi, and Tulu."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable

from agent.app.core.intent_models import LanguageMetadata
from agent.app.providers.speech_to_text.base_provider import SpeechToTextProvider
from agent.app.providers.speech_to_text.openai_compatible_stt import (
    create_stt_provider_from_env,
)
from agent.app.providers.text_to_speech.base_provider import TextToSpeechProvider
from agent.app.providers.text_to_speech.provider_factory import (
    create_tts_provider_from_env,
)


@dataclass(frozen=True)
class SupportedLanguageInfo:
    """Explicit separation between text support and speech (STT/TTS) readiness."""

    code: str
    english_name: str
    native_name: str
    text_supported: bool
    mixed_language_supported: bool
    speech_notes: str


SUPPORTED_LANGUAGES: dict[str, SupportedLanguageInfo] = {
    "en": SupportedLanguageInfo(
        code="en",
        english_name="English",
        native_name="English",
        text_supported=True,
        mixed_language_supported=True,
        speech_notes="Speech requires an online or verified configured STT/TTS provider.",
    ),
    "kn": SupportedLanguageInfo(
        code="kn",
        english_name="Kannada",
        native_name="ಕನ್ನಡ",
        text_supported=True,
        mixed_language_supported=True,
        speech_notes="Text supported via capable LLM provider; speech requires verified Kannada ASR/TTS.",
    ),
    "ml": SupportedLanguageInfo(
        code="ml",
        english_name="Malayalam",
        native_name="മലയാളം",
        text_supported=True,
        mixed_language_supported=True,
        speech_notes="Text supported via capable LLM provider; speech requires verified Malayalam ASR/TTS.",
    ),
    "hi": SupportedLanguageInfo(
        code="hi",
        english_name="Hindi",
        native_name="हिन्दी",
        text_supported=True,
        mixed_language_supported=True,
        speech_notes="Text supported via capable LLM provider; speech requires verified Hindi ASR/TTS.",
    ),
    "tcy": SupportedLanguageInfo(
        code="tcy",
        english_name="Tulu",
        native_name="ತುಳು",
        text_supported=True,
        mixed_language_supported=True,
        speech_notes=(
            "Text handling depends on LLM provider coverage (commonly transliterated in "
            "Kannada/Latin script). Tulu STT and TTS are unverified and unavailable without a tested provider."
        ),
    ),
}

_LANGUAGE_ALIASES: dict[str, str] = {
    "en": "en",
    "eng": "en",
    "english": "en",
    "kn": "kn",
    "kan": "kn",
    "kannada": "kn",
    "ml": "ml",
    "mal": "ml",
    "malayalam": "ml",
    "hi": "hi",
    "hin": "hi",
    "hindi": "hi",
    "tcy": "tcy",
    "tulu": "tcy",
}

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_KANNADA_RE = re.compile(r"[\u0C80-\u0CFF]")
_MALAYALAM_RE = re.compile(r"[\u0D00-\u0D7F]")
_LATIN_RE = re.compile(r"[A-Za-z]")

# Lexical cues for Romanised Indian-language transliterations & short acknowledgements
_ROMANISED_CUES: dict[str, tuple[str, ...]] = {
    "hi": ("mera", "meri", "kab", "kya", "hai", "haan", "nahi", "kal", "aaj", "madad", "dawai", "batao", "yaad", "asha behen"),
    "kn": ("nanna", "nanage", "yaavaga", "ide", "beku", "houdu", "illa", "naale", "ivattu", "sahaya", "heli", "maadi"),
    "ml": ("ente", "eppozhanu", "eppol", "enikku", "njan", "aanu", "alla", "naale", "innu", "sahayam", "parayumo", "veeno"),
    "tcy": ("yank", "yeenk", "ennada", "bodu", "bodchi", "inna", "elya", "andu", "ijji", "mulpule", "panle", "tulu"),
}

_SHORT_NEUTRAL_ACKS = frozenset(
    {"ok", "okay", "yes", "no", "hi", "hello", "thanks", "thank you", "confirm", "cancel", "done", "next", "please"}
)

_SWITCH_PHRASE_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:in|speak|reply|talk|switch to)\s+hindi\b", re.I), "hi"),
    (re.compile(r"\b(?:in|speak|reply|talk|switch to)\s+kannada\b", re.I), "kn"),
    (re.compile(r"\b(?:in|speak|reply|talk|switch to)\s+malayalam\b", re.I), "ml"),
    (re.compile(r"\b(?:in|speak|reply|talk|switch to)\s+tulu\b", re.I), "tcy"),
    (re.compile(r"\b(?:in|speak|reply|talk|switch to)\s+english\b", re.I), "en"),
)


class LanguageRouter:
    """Normalizes language tags, tracks preference, and attaches honest speech capability metadata."""

    def __init__(
        self,
        *,
        stt_provider: SpeechToTextProvider | None = None,
        tts_provider: TextToSpeechProvider | None = None,
    ) -> None:
        self.stt_provider = stt_provider or create_stt_provider_from_env()
        self.tts_provider = tts_provider or create_tts_provider_from_env()

    @staticmethod
    def normalize_code(raw: str | None) -> str | None:
        """Resolve ISO or common language labels into MOTHER's canonical 5 codes."""
        if not raw:
            return None
        token = raw.strip().lower()
        if token in ("auto", "detect"):
            return None
        return _LANGUAGE_ALIASES.get(token)

    @staticmethod
    def list_supported_languages() -> list[SupportedLanguageInfo]:
        """Return configured language inventory."""
        return list(SUPPORTED_LANGUAGES.values())

    @staticmethod
    def detect_script_hints(text: str) -> list[str]:
        """Observe Unicode script + Romanised transliteration cues without brittle keyword NLU."""
        hints: list[str] = []
        if _KANNADA_RE.search(text):
            hints.append("kn")
        if _MALAYALAM_RE.search(text):
            hints.append("ml")
        if _DEVANAGARI_RE.search(text):
            hints.append("hi")

        lower_words = set(re.findall(r"[a-z]+", text.lower()))
        roman_scores: dict[str, int] = {}
        lower_full = text.lower()
        for code, cues in _ROMANISED_CUES.items():
            hits = sum(1 for c in cues if (" " in c and c in lower_full) or (c in lower_words))
            if hits > 0:
                roman_scores[code] = hits
        if roman_scores:
            best_roman = max(roman_scores, key=lambda c: roman_scores[c])
            if best_roman not in hints:
                hints.append(best_roman)
        elif _LATIN_RE.search(text):
            hints.append("en")
        return hints

    @staticmethod
    def detect_explicit_language_switch(text: str) -> str | None:
        """Detect explicit user requests to switch response language mid-conversation."""
        for pat, code in _SWITCH_PHRASE_PATTERNS:
            if pat.search(text):
                return code
        return None

    @staticmethod
    def is_short_conversational_reply(text: str) -> bool:
        """Return True for brief acknowledgements/numbers that should keep active preference."""
        cleaned = re.sub(r"[^\w\s]", "", text.strip().lower())
        if not cleaned:
            return True
        if cleaned in _SHORT_NEUTRAL_ACKS:
            return True
        return len(cleaned.split()) <= 2 and bool(re.fullmatch(r"[\d/\s.-]+", cleaned) or len(cleaned) <= 4)

    @staticmethod
    def clarification_prompt_multilingual() -> str:
        """Ask the user cleanly which language they prefer without forcing English-only."""
        return (
            "Which language would you prefer for our conversation? "
            "(English / ಕನ್ನಡ / മലയാളം / हिन्दी / ತುಳು - Tulu)"
        )

    def resolve_turn_language(
        self,
        *,
        user_text: str,
        llm_detected_language: str | None,
        llm_language_uncertain: bool,
        llm_mixed_codes: Iterable[str] = (),
        explicit_language_override: str | None = None,
        persisted_preferred_language: str | None = None,
    ) -> tuple[LanguageMetadata, str]:
        """Determine active language, uncertainty, and speech availability metadata."""
        override_code = self.normalize_code(explicit_language_override) or self.detect_explicit_language_switch(user_text)
        llm_code = self.normalize_code(llm_detected_language)
        persisted_code = self.normalize_code(persisted_preferred_language)
        script_hints = self.detect_script_hints(user_text)

        normalized_mixed = [
            c
            for c in (self.normalize_code(item) for item in llm_mixed_codes)
            if c is not None
        ]
        for hint in script_hints:
            # Tulu commonly uses Kannada script; do not tag Tulu as Kannada+Tulu mixed language
            if llm_code == "tcy" and hint == "kn":
                continue
            if hint not in normalized_mixed and (llm_code and hint != llm_code):
                normalized_mixed.append(hint)

        short_ack = self.is_short_conversational_reply(user_text)
        if override_code:
            active = override_code
            uncertain = False
        elif short_ack and persisted_code:
            active = persisted_code
            uncertain = False
        elif llm_language_uncertain and not script_hints:
            active = persisted_code or llm_code or "en"
            uncertain = True
        elif llm_language_uncertain and len(script_hints) == 1 and script_hints[0] != "en":
            active = script_hints[0]
            uncertain = False
        elif llm_language_uncertain:
            active = persisted_code or llm_code or "en"
            uncertain = True
        elif llm_code:
            active = llm_code
            uncertain = False
        elif len(script_hints) == 1:
            active = script_hints[0]
            uncertain = False
        elif len(script_hints) > 1:
            active = next((c for c in script_hints if c != "en"), script_hints[0])
            uncertain = False
        elif persisted_code:
            active = persisted_code
            uncertain = False
        else:
            active = "en"
            uncertain = True

        info = SUPPORTED_LANGUAGES.get(active, SUPPORTED_LANGUAGES["en"])
        stt_meta = self.stt_provider.get_language_support(active)
        tts_meta = self.tts_provider.get_language_support(active)

        is_mixed = len(normalized_mixed) > 1 or (
            len(normalized_mixed) == 1 and normalized_mixed[0] != active
        )

        meta = LanguageMetadata(
            active_language=active,
            language_name=info.english_name,
            detected_input_language=llm_code or (script_hints[0] if script_hints else active),
            is_mixed_language=is_mixed,
            mixed_languages=normalized_mixed,
            language_uncertain=uncertain,
            text_supported=info.text_supported,
            stt_supported=stt_meta.stt_supported,
            tts_supported=tts_meta.tts_supported,
        )
        return meta, active
