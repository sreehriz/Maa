"""Stage 3.5 Voice Session Manager with clinical uncertainty gates & ephemeral audio."""

from __future__ import annotations

import base64
import hashlib
import inspect
import re
import struct
import threading
import time
from collections import OrderedDict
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
from agent.app.providers.text_to_speech.provider_factory import resolve_tts_provider_name
from agent.app.safety.danger_sign_router import DangerSignRouter
from agent.app.voice.maternal_vocab import postprocess_maternal_transcript
from agent.app.voice.speech_normalizer import normalize_for_speech

_CLINICAL_NUMBER_RE = re.compile(r"\b(?:\d{2,3}/\d{2,3}|\d{1,3}(?:\.\d+)?\s*(?:kg|mmhg|mg|weeks?|g/dl)|p\d{2,5})\b", re.I)
_LOW_CONFIDENCE_THRESHOLD = 0.78
_MAX_AUDIO_BYTES = 5 * 1024 * 1024  # 5 MB upper bound for voice clips
_TTS_CACHE_MAX_ITEMS = 24
_TTS_CACHE_TTL_SECONDS = 300.0
_ALLOWED_AUDIO_MIME_TYPES = frozenset(
    {"audio/webm", "audio/wav", "audio/x-wav", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/flac"}
)


def _accepts_voice_override_kwarg(provider: TextToSpeechProvider) -> bool:
    """Safely inspect synthesize() signature for voice_override without breaking mock providers."""
    try:
        sig = inspect.signature(provider.synthesize)
        return "voice_override" in sig.parameters
    except (TypeError, ValueError):
        return False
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
    provider_name: str = ""
    cache_hit: bool = False
    latency_ms: int = 0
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
        self._tts_cache: OrderedDict[str, tuple[float, VoiceSynthesizeResponse]] = OrderedDict()
        self._cache_lock = threading.Lock()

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

        post = postprocess_maternal_transcript(
            res.text,
            language_code=res.language_code,
            confidence=res.confidence,
        )
        final_transcript = post.normalized_text

        urgent = tuple(
            self.danger_sign_router.extract_explicit_approved_danger_signs(
                final_transcript, include_offline_fallback_phrases=True
            )
        )
        uncertain_reason: str | None = post.confirmation_message
        if res.confidence is not None and res.confidence < _LOW_CONFIDENCE_THRESHOLD:
            low_conf_note = (
                f"Low speech recognition confidence ({res.confidence:.2f}). "
                "Please review or edit the transcript before sending."
            )
            uncertain_reason = (
                f"{uncertain_reason} ({low_conf_note})"
                if uncertain_reason and "Low speech" not in uncertain_reason
                else low_conf_note
            )
        elif uncertain_reason is None and _CLINICAL_NUMBER_RE.search(final_transcript):
            uncertain_reason = (
                "Spoken transcript includes clinical numbers or IDs. "
                "Please verify exact digits before sending so measurements are never misrecorded."
            )

        return VoiceTranscribeResponse(
            status="transcribed",
            transcript=final_transcript,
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
        voice_id: str | None = None,
        is_online: bool = True,
    ) -> VoiceSynthesizeResponse:
        """Normalize Markdown/symbols out of text and synthesize spoken audio."""
        provider_name = resolve_tts_provider_name(self.tts_provider)
        clean_lang = (language_code or "en").strip().lower()
        spoken_text = normalize_for_speech(text, language_code=clean_lang)
        if not spoken_text:
            return VoiceSynthesizeResponse(
                status="unavailable",
                language_code=clean_lang,
                provider_name=provider_name,
                error_detail="No speakable prose remained after removing formatting symbols.",
            )

        clean_voice = (voice_id or "").strip() or None
        cache_key: str | None = None
        if is_online and len(spoken_text) <= 600:
            raw_key = f"{provider_name}|{clean_lang}|{clean_voice or 'default'}|{spoken_text}"
            cache_key = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
            now = time.monotonic()
            with self._cache_lock:
                entry = self._tts_cache.get(cache_key)
                if entry is not None:
                    created_at, cached = entry
                    if now - created_at <= _TTS_CACHE_TTL_SECONDS:
                        self._tts_cache.move_to_end(cache_key)
                        return VoiceSynthesizeResponse(
                            status=cached.status,
                            audio_base64=cached.audio_base64,
                            mime_type=cached.mime_type,
                            language_code=cached.language_code,
                            voice_id=cached.voice_id,
                            provider_name=cached.provider_name,
                            cache_hit=True,
                            latency_ms=0,
                            error_detail=None,
                        )
                    self._tts_cache.pop(cache_key, None)

        started = time.perf_counter()
        try:
            if clean_voice and _accepts_voice_override_kwarg(self.tts_provider):
                res = self.tts_provider.synthesize(  # type: ignore[call-arg]
                    spoken_text,
                    language_code=clean_lang,
                    offline=not is_online,
                    voice_override=clean_voice,
                )
            else:
                res = self.tts_provider.synthesize(
                    spoken_text,
                    language_code=clean_lang,
                    offline=not is_online,
                )
        except TTSProviderUnavailableError as exc:
            return VoiceSynthesizeResponse(
                status="unavailable",
                language_code=clean_lang,
                provider_name=provider_name,
                latency_ms=max(0, int((time.perf_counter() - started) * 1000)),
                error_detail=str(exc),
            )

        elapsed_ms = max(0, int((time.perf_counter() - started) * 1000))
        encoded = base64.b64encode(res.audio_bytes).decode("ascii")
        response = VoiceSynthesizeResponse(
            status="synthesized",
            audio_base64=encoded,
            mime_type=res.mime_type,
            language_code=res.language_code,
            voice_id=res.voice_id,
            provider_name=provider_name,
            cache_hit=False,
            latency_ms=elapsed_ms,
        )
        if cache_key is not None and is_online:
            with self._cache_lock:
                self._tts_cache[cache_key] = (time.monotonic(), response)
                self._tts_cache.move_to_end(cache_key)
                while len(self._tts_cache) > _TTS_CACHE_MAX_ITEMS:
                    self._tts_cache.popitem(last=False)
        return response
