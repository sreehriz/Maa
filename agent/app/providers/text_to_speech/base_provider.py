"""Provider-independent Text-to-Speech interface with explicit voice availability metadata."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass


class TTSProviderUnavailableError(RuntimeError):
    """Raised when speech synthesis is unavailable for the requested language/mode."""


@dataclass(frozen=True)
class TTSLanguageSupport:
    """Explicit voice synthesis metadata distinguishing verified vs unavailable voices."""

    language_code: str
    tts_supported: bool
    available_voices: tuple[str, ...] = ()
    status_note: str = ""


@dataclass(frozen=True)
class SynthesisResult:
    """Normalized voice output response."""

    audio_bytes: bytes
    mime_type: str
    language_code: str
    voice_id: str


class TextToSpeechProvider(ABC):
    """Abstract TTS interface for future spoken assistant replies."""

    @abstractmethod
    def get_language_support(self, language_code: str) -> TTSLanguageSupport:
        """Report whether TTS voice output is supported and available."""

    @abstractmethod
    def synthesize(
        self,
        text: str,
        *,
        language_code: str,
        offline: bool = False,
    ) -> SynthesisResult:
        """Synthesize spoken audio if provider and voice are available."""


class NullUnconfiguredTTSProvider(TextToSpeechProvider):
    """Default Stage 1 TTS provider honestly reporting voice synthesis unavailable."""

    def get_language_support(self, language_code: str) -> TTSLanguageSupport:
        code = language_code.strip().lower()
        if code == "tcy":
            return TTSLanguageSupport(
                language_code="tcy",
                tts_supported=False,
                available_voices=(),
                status_note="Tulu speech synthesis is not configured or verified.",
            )
        return TTSLanguageSupport(
            language_code=code,
            tts_supported=False,
            available_voices=(),
            status_note="Text-to-speech provider is not configured in Stage 1.",
        )

    def synthesize(
        self,
        text: str,
        *,
        language_code: str,
        offline: bool = False,
    ) -> SynthesisResult:
        support = self.get_language_support(language_code)
        raise TTSProviderUnavailableError(support.status_note)
