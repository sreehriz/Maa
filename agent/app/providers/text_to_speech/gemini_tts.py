"""Google Gemini neural Text-to-Speech provider for native Malayalam, Kannada, Hindi, and English.

Uses `gemini-2.5-flash-preview-tts` via `generateContent` (`responseModalities=["AUDIO"]`)
with server-side `x-goog-api-key` authentication, selecting dedicated prebuilt female
voices without artificial pitch shifting, and converts returned 24 kHz 16-bit PCM bytes
cleanly into standard playable WAV audio (`audio/wav`).
"""

from __future__ import annotations

import base64
import io
import os
import re
import wave
from dataclasses import dataclass

import httpx
from pydantic import SecretStr

from agent.app.providers.llm.openai_compatible_provider import validate_endpoint_url
from agent.app.providers.text_to_speech.base_provider import (
    SynthesisResult,
    TextToSpeechProvider,
    TTSLanguageSupport,
    TTSProviderUnavailableError,
)

_DEFAULT_GEMINI_NATIVE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
_RATE_PARAM_RE = re.compile(r"rate=(\d+)", re.I)

_LANGUAGE_DISPLAY_AND_LOCALE: dict[str, tuple[str, str]] = {
    "ml": ("Malayalam", "ml-IN"),
    "kn": ("Kannada", "kn-IN"),
    "hi": ("Hindi", "hi-IN"),
    "en": ("Indian English", "en-IN"),
}

# Prebuilt Gemini female voices evaluated cleanly without artificial pitch shifting.
_DEFAULT_FEMALE_VOICE_BY_LANGUAGE: dict[str, str] = {
    "ml": "Aoede",
    "kn": "Kore",
    "hi": "Aoede",
    "en": "Zephyr",
}

_FEMALE_VOICE_CATALOG_BY_LANGUAGE: dict[str, tuple[str, ...]] = {
    "ml": ("Aoede", "Kore", "Zephyr"),
    "kn": ("Kore", "Aoede", "Zephyr"),
    "hi": ("Aoede", "Kore", "Zephyr"),
    "en": ("Zephyr", "Aoede", "Kore"),
}

_ALLOWED_GEMINI_VOICES = frozenset({"Aoede", "Kore", "Zephyr", "Leda"})


def pcm_l16_to_wav_bytes(pcm_bytes: bytes, *, sample_rate: int = 24000, channels: int = 1) -> bytes:
    """Wrap raw 16-bit signed linear PCM audio bytes in a standard RIFF WAV container."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


@dataclass(frozen=True)
class GeminiTTSConfig:
    """Server-side configuration for Gemini neural female TTS."""

    model_name: str = "gemini-2.5-flash-preview-tts"
    base_url: str = _DEFAULT_GEMINI_NATIVE_BASE_URL
    default_voice_id: str = "Aoede"
    malayalam_voice_id: str = "Aoede"
    kannada_voice_id: str = "Kore"
    hindi_voice_id: str = "Aoede"
    english_voice_id: str = "Zephyr"
    api_key: SecretStr | None = None
    timeout_seconds: float = 45.0
    tulu_verified: bool = False


class GeminiMultimodalTTSProvider(TextToSpeechProvider):
    """Gemini `generateContent` AUDIO adapter supporting native Malayalam & Kannada female voices."""

    def __init__(
        self,
        config: GeminiTTSConfig,
        *,
        http_client: httpx.Client | None = None,
    ) -> None:
        validated = validate_endpoint_url(config.base_url)
        if config.api_key is None or not config.api_key.get_secret_value().strip():
            raise ValueError("Missing API key for Gemini TTS provider.")
        self._config = GeminiTTSConfig(
            model_name=config.model_name.strip() or "gemini-2.5-flash-preview-tts",
            base_url=validated,
            default_voice_id=config.default_voice_id.strip() or "Aoede",
            malayalam_voice_id=config.malayalam_voice_id.strip() or "Aoede",
            kannada_voice_id=config.kannada_voice_id.strip() or "Kore",
            hindi_voice_id=config.hindi_voice_id.strip() or "Aoede",
            english_voice_id=config.english_voice_id.strip() or "Zephyr",
            api_key=config.api_key,
            timeout_seconds=config.timeout_seconds,
            tulu_verified=config.tulu_verified,
        )
        self._owns_client = http_client is None
        self._client = http_client or httpx.Client(timeout=config.timeout_seconds)

    @property
    def provider_name(self) -> str:
        return "gemini"

    def resolve_voice_for_language(self, language_code: str, voice_override: str | None = None) -> str:
        """Select native female voice ID for a language without falling back to English phrasing."""
        if voice_override and voice_override.strip() in _ALLOWED_GEMINI_VOICES:
            return voice_override.strip()
        code = (language_code or "").strip().lower()
        mapping = {
            "ml": self._config.malayalam_voice_id,
            "kn": self._config.kannada_voice_id,
            "hi": self._config.hindi_voice_id,
            "en": self._config.english_voice_id,
        }
        selected = mapping.get(code) or _DEFAULT_FEMALE_VOICE_BY_LANGUAGE.get(code) or self._config.default_voice_id
        return selected if selected in _ALLOWED_GEMINI_VOICES else "Aoede"

    def get_language_support(self, language_code: str) -> TTSLanguageSupport:
        code = (language_code or "").strip().lower()
        if code == "tcy" and not self._config.tulu_verified:
            return TTSLanguageSupport(
                language_code="tcy",
                tts_supported=False,
                available_voices=(),
                status_note=(
                    "Tulu speech synthesis is not verified on Gemini; "
                    "text fallback remains enabled without voice substitution."
                ),
            )
        if code in _LANGUAGE_DISPLAY_AND_LOCALE or (code == "tcy" and self._config.tulu_verified):
            voices = _FEMALE_VOICE_CATALOG_BY_LANGUAGE.get(code, (self._config.default_voice_id,))
            return TTSLanguageSupport(
                language_code=code,
                tts_supported=True,
                available_voices=voices,
                status_note=(
                    f"Gemini neural female TTS ({self._config.model_name}, voice={self.resolve_voice_for_language(code)}; requires internet)."
                ),
            )
        return TTSLanguageSupport(
            language_code=code,
            tts_supported=False,
            available_voices=(),
            status_note=f"Language '{code}' is not configured for Gemini speech synthesis.",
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

        lang_name, locale = _LANGUAGE_DISPLAY_AND_LOCALE.get(code, ("the requested language", code))
        voice_id = self.resolve_voice_for_language(code, voice_override=voice_override)
        endpoint = f"{self._config.base_url}/models/{self._config.model_name}:generateContent"

        # Instruct verbatim reading with native articulation and warm maternal-health pacing.
        prompt = (
            f"Read aloud verbatim in {lang_name} ({locale}) using a warm, calm, reassuring "
            "natural female voice with native pronunciation and gentle sentence pauses. "
            "Do not translate, summarize, or add extra words:\n\n"
            f"{clean_text[:1800]}"
        )
        body = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {
                            "voiceName": voice_id,
                        }
                    }
                },
            },
        }
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self._config.api_key.get_secret_value().strip(),
        }

        try:
            resp = self._client.post(
                endpoint,
                headers=headers,
                json=body,
                timeout=self._config.timeout_seconds,
            )
        except httpx.TimeoutException as exc:
            raise TTSProviderUnavailableError(
                "Gemini speech synthesis timed out. Please retry playback."
            ) from exc
        except httpx.HTTPError as exc:
            raise TTSProviderUnavailableError(
                "Network error contacting Gemini speech synthesis service."
            ) from exc

        if resp.status_code == 429:
            raise TTSProviderUnavailableError(
                "Speech service rate limit reached (HTTP 429). Please wait a moment before replaying."
            )
        if resp.status_code in (401, 403):
            raise TTSProviderUnavailableError(
                "Text-to-speech credentials are unauthorized or invalid."
            )
        if resp.status_code != 200:
            raise TTSProviderUnavailableError(
                f"Gemini speech synthesis returned HTTP {resp.status_code}."
            )

        try:
            data = resp.json()
            candidates = data.get("candidates") or []
            parts = (candidates[0].get("content") or {}).get("parts") or []
            inline_data = None
            for part in parts:
                if isinstance(part, dict) and isinstance(part.get("inlineData"), dict):
                    inline_data = part["inlineData"]
                    break
            if not inline_data or not inline_data.get("data"):
                raise ValueError("Missing inline audio payload")
            raw_audio = base64.b64decode(str(inline_data["data"]))
            raw_mime = str(inline_data.get("mimeType") or "audio/L16;codec=pcm;rate=24000")
        except Exception as exc:
            raise TTSProviderUnavailableError(
                "Gemini speech synthesis returned an unreadable audio payload."
            ) from exc

        if not raw_audio:
            raise TTSProviderUnavailableError("Gemini speech synthesis produced empty audio.")

        lower_mime = raw_mime.lower()
        if "audio/l16" in lower_mime or "codec=pcm" in lower_mime:
            rate_match = _RATE_PARAM_RE.search(lower_mime)
            sample_rate = int(rate_match.group(1)) if rate_match else 24000
            out_bytes = pcm_l16_to_wav_bytes(raw_audio, sample_rate=sample_rate)
            out_mime = "audio/wav"
        else:
            out_bytes = raw_audio
            out_mime = raw_mime.split(";", 1)[0].strip() or "audio/wav"

        return SynthesisResult(
            audio_bytes=out_bytes,
            mime_type=out_mime,
            language_code=code,
            voice_id=voice_id,
        )


def build_gemini_tts_config_from_env(environ: dict[str, str] | None = None) -> GeminiTTSConfig | None:
    """Resolve Gemini TTS settings cleanly without exposing secrets."""
    env = os.environ if environ is None else environ
    api_key = env.get("MOTHER_TTS_API_KEY", "").strip() or env.get("MOTHER_LLM_API_KEY", "").strip()
    if not api_key:
        return None
    raw_voice = env.get("MOTHER_TTS_VOICE", "").strip()
    default_voice = raw_voice if raw_voice in _ALLOWED_GEMINI_VOICES else "Aoede"
    ml_voice = env.get("MOTHER_TTS_VOICE_ML", "").strip() or "Aoede"
    kn_voice = env.get("MOTHER_TTS_VOICE_KN", "").strip() or "Kore"
    hi_voice = env.get("MOTHER_TTS_VOICE_HI", "").strip() or "Aoede"
    en_voice = env.get("MOTHER_TTS_VOICE_EN", "").strip() or "Zephyr"
    model = env.get("MOTHER_TTS_MODEL", "").strip()
    if not model or "tts" not in model.lower() or "gpt" in model.lower():
        model = "gemini-2.5-flash-preview-tts"
    base_url = env.get("MOTHER_TTS_BASE_URL", "").strip() or _DEFAULT_GEMINI_NATIVE_BASE_URL
    timeout_raw = env.get("MOTHER_TTS_TIMEOUT_SECONDS", "").strip() or "45"
    try:
        timeout = max(5.0, float(timeout_raw))
    except ValueError:
        timeout = 45.0
    return GeminiTTSConfig(
        model_name=model,
        base_url=base_url,
        default_voice_id=default_voice,
        malayalam_voice_id=ml_voice,
        kannada_voice_id=kn_voice,
        hindi_voice_id=hi_voice,
        english_voice_id=en_voice,
        api_key=SecretStr(api_key),
        timeout_seconds=timeout,
        tulu_verified=env.get("MOTHER_TTS_TULU_VERIFIED", "").strip().lower() == "true",
    )
