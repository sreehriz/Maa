"""Microsoft Edge Neural Text-to-Speech provider (`edge-tts`) with native female Indian voices.

Routes strictly per language without substituting English voices:
- Malayalam (`ml`): `ml-IN-SobhanaNeural` (Native Female)
- Kannada (`kn`): `kn-IN-SapnaNeural` (Native Female)
- Hindi (`hi`): `hi-IN-SwaraNeural` (Native Female)
- English (`en`): `en-IN-NeerjaNeural`, `en-IN-NeerjaExpressiveNeural` (Indian Female)
- Tulu (`tcy`): Blocked unless `MOTHER_TTS_TULU_VERIFIED=true`.
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import os
from dataclasses import dataclass

from agent.app.providers.text_to_speech.base_provider import (
    SynthesisResult,
    TextToSpeechProvider,
    TTSLanguageSupport,
    TTSProviderUnavailableError,
)

_EDGE_FEMALE_VOICES_BY_LANG: dict[str, tuple[str, ...]] = {
    "ml": ("ml-IN-SobhanaNeural",),
    "kn": ("kn-IN-SapnaNeural",),
    "hi": ("hi-IN-SwaraNeural",),
    "en": ("en-IN-NeerjaNeural", "en-IN-NeerjaExpressiveNeural"),
}


async def _collect_edge_mp3(
    *,
    text: str,
    voice: str,
    rate: str,
    timeout_seconds: float,
) -> bytes:
    import edge_tts

    async def _run() -> bytes:
        comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch="+0Hz")
        audio_buf = bytearray()
        async for chunk in comm.stream():
            if isinstance(chunk, dict) and chunk.get("type") == "audio":
                data = chunk.get("data")
                if isinstance(data, (bytes, bytearray)):
                    audio_buf.extend(data)
        return bytes(audio_buf)

    return await asyncio.wait_for(_run(), timeout=timeout_seconds)


@dataclass(frozen=True)
class EdgeNeuralTTSConfig:
    """Server-side configuration for Microsoft Edge Neural TTS."""

    malayalam_voice_id: str = "ml-IN-SobhanaNeural"
    kannada_voice_id: str = "kn-IN-SapnaNeural"
    hindi_voice_id: str = "hi-IN-SwaraNeural"
    english_voice_id: str = "en-IN-NeerjaNeural"
    speaking_rate_ssml: str = "-4%"
    timeout_seconds: float = 12.0
    max_spoken_chars: int = 550
    tulu_verified: bool = False


def _trim_at_sentence_boundary(text: str, max_chars: int) -> str:
    clean = " ".join(text.split()).strip()
    if len(clean) <= max_chars:
        return clean
    clipped = clean[:max_chars]
    for sep in (". ", "! ", "? ", "। ", "॥ "):
        pos = clipped.rfind(sep)
        if pos >= max_chars // 2:
            return clipped[: pos + 1].strip()
    space_pos = clipped.rfind(" ")
    return (clipped[:space_pos] if space_pos > 40 else clipped).strip()


class EdgeNeuralTTSProvider(TextToSpeechProvider):
    """Zero-API-key native neural female TTS provider backed by `edge-tts` WebSocket."""

    def __init__(self, config: EdgeNeuralTTSConfig | None = None) -> None:
        self._config = config or EdgeNeuralTTSConfig()

    @property
    def provider_name(self) -> str:
        return "edge_neural"

    def resolve_voice_for_language(self, language_code: str, voice_override: str | None = None) -> str:
        code = (language_code or "").strip().lower()
        allowed = _EDGE_FEMALE_VOICES_BY_LANG.get(code, ())
        if voice_override and voice_override.strip() in allowed:
            return voice_override.strip()
        defaults = {
            "ml": self._config.malayalam_voice_id,
            "kn": self._config.kannada_voice_id,
            "hi": self._config.hindi_voice_id,
            "en": self._config.english_voice_id,
        }
        chosen = defaults.get(code, "")
        return chosen if chosen in allowed else (allowed[0] if allowed else "")

    def get_language_support(self, language_code: str) -> TTSLanguageSupport:
        code = (language_code or "").strip().lower()
        if code == "tcy" and not self._config.tulu_verified:
            return TTSLanguageSupport(
                language_code="tcy",
                tts_supported=False,
                available_voices=(),
                status_note=(
                    "Tulu speech synthesis is not verified; "
                    "text fallback remains enabled without Kannada/English voice substitution."
                ),
            )
        if code in _EDGE_FEMALE_VOICES_BY_LANG:
            voices = _EDGE_FEMALE_VOICES_BY_LANG[code]
            return TTSLanguageSupport(
                language_code=code,
                tts_supported=True,
                available_voices=voices,
                status_note=f"Native Neural Female TTS active ({voices[0]}; requires internet).",
            )
        return TTSLanguageSupport(
            language_code=code,
            tts_supported=False,
            available_voices=(),
            status_note=f"Language '{code}' is not configured for Edge Neural synthesis.",
        )

    def synthesize(
        self,
        text: str,
        *,
        language_code: str,
        offline: bool = False,
        voice_override: str | None = None,
    ) -> SynthesisResult:
        if offline:
            raise TTSProviderUnavailableError("Cloud neural speech synthesis is unavailable while offline.")

        clean_text = (text or "").strip()
        if not clean_text:
            raise TTSProviderUnavailableError("Empty text cannot be synthesized to speech.")

        code = (language_code or "").strip().lower()
        support = self.get_language_support(code)
        if not support.tts_supported:
            raise TTSProviderUnavailableError(support.status_note)

        voice_id = self.resolve_voice_for_language(code, voice_override=voice_override)
        bounded_text = _trim_at_sentence_boundary(clean_text, self._config.max_spoken_chars)

        # Execute asyncio WebSocket client inside a dedicated thread with bounded retry on timeout.
        def _synthesize_once(target_text: str, timeout_s: float) -> bytes:
            def _runner() -> bytes:
                return asyncio.run(
                    _collect_edge_mp3(
                        text=target_text,
                        voice=voice_id,
                        rate=self._config.speaking_rate_ssml,
                        timeout_seconds=timeout_s,
                    )
                )

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(_runner)
                return future.result(timeout=timeout_s + 2.0)

        try:
            try:
                mp3_bytes = _synthesize_once(bounded_text, self._config.timeout_seconds)
            except (TimeoutError, concurrent.futures.TimeoutError):
                shorter = _trim_at_sentence_boundary(bounded_text, 260)
                mp3_bytes = _synthesize_once(shorter, self._config.timeout_seconds)
        except ModuleNotFoundError as exc:
            raise TTSProviderUnavailableError(
                "edge-tts package is not installed on the backend server."
            ) from exc
        except (TimeoutError, concurrent.futures.TimeoutError) as exc:
            raise TTSProviderUnavailableError("Neural speech synthesis timed out.") from exc
        except Exception as exc:
            raise TTSProviderUnavailableError(
                "Neural speech service is currently unreachable. Please check internet connection."
            ) from exc

        if not mp3_bytes:
            raise TTSProviderUnavailableError("Neural speech synthesis produced empty audio.")

        return SynthesisResult(
            audio_bytes=mp3_bytes,
            mime_type="audio/mpeg",
            language_code=code,
            voice_id=voice_id,
        )


def build_edge_neural_tts_config_from_env(environ: dict[str, str] | None = None) -> EdgeNeuralTTSConfig:
    env = os.environ if environ is None else environ
    timeout_raw = env.get("MOTHER_TTS_TIMEOUT_SECONDS", "").strip() or "12"
    try:
        timeout = max(5.0, float(timeout_raw))
    except ValueError:
        timeout = 12.0
    return EdgeNeuralTTSConfig(
        malayalam_voice_id=env.get("MOTHER_TTS_VOICE_ML", "").strip() or "ml-IN-SobhanaNeural",
        kannada_voice_id=env.get("MOTHER_TTS_VOICE_KN", "").strip() or "kn-IN-SapnaNeural",
        hindi_voice_id=env.get("MOTHER_TTS_VOICE_HI", "").strip() or "hi-IN-SwaraNeural",
        english_voice_id=env.get("MOTHER_TTS_VOICE_EN", "").strip() or "en-IN-NeerjaNeural",
        timeout_seconds=timeout,
        tulu_verified=env.get("MOTHER_TTS_TULU_VERIFIED", "").strip().lower() == "true",
    )
