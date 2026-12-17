"""Provider-independent Speech-to-Text interface with explicit language metadata."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass


class SpeechProviderUnavailableError(RuntimeError):
    """Raised when no speech-to-text provider supports the requested language/mode."""


@dataclass(frozen=True)
class STTLanguageSupport:
    """Explicit ASR capability metadata distinguishing verified vs unverified languages."""

    language_code: str
    stt_supported: bool
    status_note: str


@dataclass(frozen=True)
class TranscriptionResult:
    """Normalized voice transcription response."""

    text: str
    language_code: str
    confidence: float | None = None
    is_code_switched: bool = False


class SpeechToTextProvider(ABC):
    """Abstract STT interface for future voice input support."""

    @abstractmethod
    def get_language_support(self, language_code: str) -> STTLanguageSupport:
        """Report whether STT is verified and available for the given language."""

    @abstractmethod
    def transcribe(
        self,
        audio_bytes: bytes,
        *,
        language_hint: str | None = None,
        offline: bool = False,
    ) -> TranscriptionResult:
        """Transcribe audio input if provider and language support it."""


class NullUnconfiguredSTTProvider(SpeechToTextProvider):
    """Default Stage 1 STT provider honestly reporting speech recognition unavailable."""

    def get_language_support(self, language_code: str) -> STTLanguageSupport:
        code = language_code.strip().lower()
        if code == "tcy":
            return STTLanguageSupport(
                language_code="tcy",
                stt_supported=False,
                status_note="Tulu speech recognition is not configured or verified.",
            )
        return STTLanguageSupport(
            language_code=code,
            stt_supported=False,
            status_note="Speech-to-text provider is not configured in Stage 1.",
        )

    def transcribe(
        self,
        audio_bytes: bytes,
        *,
        language_hint: str | None = None,
        offline: bool = False,
    ) -> TranscriptionResult:
        code = (language_hint or "unknown").strip().lower()
        support = self.get_language_support(code)
        raise SpeechProviderUnavailableError(support.status_note)
