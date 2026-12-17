"""Stage 3.5 Voice Session Manager with clinical uncertainty gates & ephemeral audio."""

from __future__ import annotations

import base64
import re
import struct
from dataclasses import dataclass

from agent.app.providers.speech_to_text.base_provider import (
    SpeechProviderUnavailableError,
    SpeechToTextProvider,
)
from agent.app.providers.speech_to_text.gemini_stt import accepts_mime_type_kwarg
from agent.app.providers.text_to_speech.base_provider import (
    TextToSpeechProvider,
    TTSProviderUnavailableError,
)
from agent.app.safety.danger_sign_router import DangerSignRouter

_CLINICAL_NUMBER_RE = re.compile(r"\b(?:\d{2,3}/\d{2,3}|\d{1,3}(?:\.\d+)?\s*(?:kg|mmhg|mg|weeks?|g/dl)|p\d{2,5})\b", re.I)
_LOW_CONFIDENCE_THRESHOLD = 0.78
_MAX_AUDIO_BYTES = 5 * 1024 * 1024  # 5 MB upper bound for voice clips
_ALLOWED_AUDIO_MIME_TYPES = frozenset(
    {"audio/webm", "audio/wav", "audio/x-wav", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/flac"}
)
def _is_near_silent_pcm_wav(raw_bytes: bytes) -> bool:
    """Detect silent or ultra-low-energy 16-bit PCM WAV clips cleanly before STT calls."""
    if len(raw_bytes) < 44 or raw_bytes[:4] != b"RIFF" or raw_bytes[8:12] != b"WAVE":
        return False
    pcm = raw_bytes[44:]
    if len(pcm) < 32:
        return True
    sample_count = min(4000, len(pcm) // 2)
    peak = 0
    for idx in range(0, sample_count * 2, 2):
        val = abs(struct.unpack_from("<h", pcm, idx)[0])
        if val > peak:
            peak = val
    return peak < 60


@dataclass(frozen=True)
class VoiceTranscribeResponse:
    """Normalized voice transcription payload returned to the portal for user review."""

    status: str  # "transcribed" | "unavailable"
    transcript: str = ""
    language_code: str = "en"
    confidence: float | None = None
    is_code_switched: bool = False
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


_FORBIDDEN_FILE_MAGICS = (b"MZ", b"%PDF", b"PK\x03\x04", b"<script", b"<html", b"<!DOCTYPE")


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
        mime_type: str = "audio/webm",
        is_online: bool = True,
    ) -> VoiceTranscribeResponse:
        """Transcribe bounded audio payload cleanly without persisting raw audio bytes."""
        clean_mime = (mime_type or "audio/webm").split(";", 1)[0].strip().lower()
        if clean_mime not in _ALLOWED_AUDIO_MIME_TYPES:
            return VoiceTranscribeResponse(
                status="unavailable",
                error_detail=f"Unsupported audio format '{clean_mime}'.",
            )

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
        if len(raw_bytes) > _MAX_AUDIO_BYTES:
            return VoiceTranscribeResponse(
                status="unavailable",
                error_detail="Audio recording exceeds maximum 5 MB upload size.",
            )
        if raw_bytes.startswith(_FORBIDDEN_FILE_MAGICS) or b"<script" in raw_bytes[:128].lower():
            return VoiceTranscribeResponse(
                status="unavailable",
                error_detail="Rejected non-audio executable or document payload.",
            )
        if (len(raw_bytes) >= 16 and not any(raw_bytes)) or _is_near_silent_pcm_wav(raw_bytes):
            return VoiceTranscribeResponse(
                status="unavailable",
                language_code=(language_hint or "en").strip().lower(),
                error_detail="Only silence or very quiet ambient sound was detected in the recording. Please speak clearly and retry.",
            )

        try:
            if accepts_mime_type_kwarg(self.stt_provider):
                res = self.stt_provider.transcribe(  # type: ignore[call-arg]
                    raw_bytes,
                    language_hint=language_hint,
                    offline=not is_online,
                    mime_type=clean_mime,
                )
            else:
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
            is_code_switched=res.is_code_switched,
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
