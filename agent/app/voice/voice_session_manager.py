"""Stage 3.5 Voice Session Manager with clinical uncertainty gates & ephemeral audio."""

from __future__ import annotations

import base64
import re
from dataclasses import dataclass

from agent.app.providers.speech_to_text.base_provider import (
    SpeechProviderUnavailableError,
    SpeechToTextProvider,
)
from agent.app.providers.text_to_speech.base_provider import (
    TextToSpeechProvider,
    TTSProviderUnavailableError,
)
from agent.app.safety.danger_sign_router import DangerSignRouter

_CLINICAL_NUMBER_RE = re.compile(r"\b(?:\d{2,3}/\d{2,3}|\d{1,3}(?:\.\d+)?\s*(?:kg|mmhg|mg|weeks?|g/dl)|p\d{2,5})\b", re.I)
_LOW_CONFIDENCE_THRESHOLD = 0.78


@dataclass(frozen=True)
class VoiceTranscribeResponse:
    """Normalized voice transcription payload returned to the portal for user review."""

    status: str  # "transcribed" | "unavailable"
    transcript: str = ""
    language_code: str = "en"
    confidence: float | None = None
    requires_transcript_confirmation: bool = True
    uncertainty_reason: str | None = None
    urgent_danger_signs_detected: tuple[str, ...] = ()
    error_detail: str | None = None


@dataclass(frozen=True)
class VoiceSynthesizeResponse:
    """Normalized spoken audio response payload."""

    status: str  # "synthesized" | "unavailable"
    audio_base64: str | None = None
    mime_type: str = "audio/mpeg"
    language_code: str = "en"
    voice_id: str | None = None
    error_detail: str | None = None


class VoiceSessionManager:
    """Coordinates ephemeral STT/TTS calls while protecting clinical & privacy safety."""

    def __init__(
        self,
        *,
        stt_provider: SpeechToTextProvider,
        tts_provider: TextToSpeechProvider,
        danger_sign_router: DangerSignRouter | None = None,
    ) -> None:
        self.stt_provider = stt_provider
        self.tts_provider = tts_provider
        self.danger_sign_router = danger_sign_router or DangerSignRouter()

    def transcribe_audio_b64(
        self,
        *,
        audio_base64: str,
        language_hint: str | None = None,
        is_online: bool = True,
    ) -> VoiceTranscribeResponse:
        """Transcribe bounded audio payload cleanly without persisting raw audio bytes."""
        try:
            raw_bytes = base64.b64decode(audio_base64, validate=True)
        except Exception:
            return VoiceTranscribeResponse(
                status="unavailable",
                error_detail="Invalid encoded audio payload.",
            )

        if len(raw_bytes) == 0:
            return VoiceTranscribeResponse(
                status="unavailable",
                error_detail="Empty audio recording cannot be transcribed.",
            )

        try:
            res = self.stt_provider.transcribe(
                raw_bytes,
                language_hint=language_hint,
                offline=not is_online,
            )
        except SpeechProviderUnavailableError as exc:
            return VoiceTranscribeResponse(
                status="unavailable",
                language_code=(language_hint or "en").strip().lower(),
                error_detail=str(exc),
            )
        finally:
            # Explicit ephemeral cleanup reference drop
            del raw_bytes

        urgent = tuple(
            self.danger_sign_router.extract_explicit_approved_danger_signs(
                res.text, include_offline_fallback_phrases=True
            )
        )
        uncertain_reason: str | None = None
        if res.confidence is not None and res.confidence < _LOW_CONFIDENCE_THRESHOLD:
            uncertain_reason = (
                f"Low speech recognition confidence ({res.confidence:.2f}). "
                "Please review or edit the transcript before sending."
            )
        elif _CLINICAL_NUMBER_RE.search(res.text):
            uncertain_reason = (
                "Spoken transcript includes clinical numbers or IDs. "
                "Please verify exact digits before sending so measurements are never misrecorded."
            )

        return VoiceTranscribeResponse(
            status="transcribed",
            transcript=res.text,
            language_code=res.language_code,
            confidence=res.confidence,
            requires_transcript_confirmation=True,
            uncertainty_reason=uncertain_reason,
            urgent_danger_signs_detected=urgent,
        )

    def synthesize_speech(
        self,
        *,
        text: str,
        language_code: str,
        is_online: bool = True,
    ) -> VoiceSynthesizeResponse:
        """Synthesize assistant text to base64 audio without persisting raw clips."""
        try:
            res = self.tts_provider.synthesize(
                text,
                language_code=language_code,
                offline=not is_online,
            )
        except TTSProviderUnavailableError as exc:
            return VoiceSynthesizeResponse(
                status="unavailable",
                language_code=language_code.strip().lower(),
                error_detail=str(exc),
            )

        encoded = base64.b64encode(res.audio_bytes).decode("ascii")
        return VoiceSynthesizeResponse(
            status="synthesized",
            audio_base64=encoded,
            mime_type=res.mime_type,
            language_code=res.language_code,
            voice_id=res.voice_id,
        )
