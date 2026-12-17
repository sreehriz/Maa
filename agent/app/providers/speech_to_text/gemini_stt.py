"""Google Gemini multimodal Speech-to-Text provider (Stage 4.4).

Uses server-side `x-goog-api-key` via `generateContent` inline audio data to
transcribe English, Kannada, Malayalam, Hindi, and mixed-language speech cleanly
without storing audio bytes. Tulu (`tcy`) remains strictly unverified/blocked
unless explicitly evaluated and verified.
"""

from __future__ import annotations

import base64
import inspect
import json
import re
from dataclasses import dataclass

import httpx
from pydantic import SecretStr

from agent.app.providers.llm.openai_compatible_provider import validate_endpoint_url
from agent.app.providers.speech_to_text.base_provider import (
    SpeechProviderUnavailableError,
    SpeechToTextProvider,
    STTLanguageSupport,
    TranscriptionResult,
)

_VERIFIED_GEMINI_STT_LANGS = frozenset({"en", "kn", "ml", "hi"})
_DEFAULT_GEMINI_NATIVE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
_JSON_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.I)


@dataclass(frozen=True)
class GeminiSTTConfig:
    """Server-side configuration for Gemini multimodal speech transcription."""

    model_name: str = "gemini-2.5-flash"
    base_url: str = _DEFAULT_GEMINI_NATIVE_BASE_URL
    api_key: SecretStr | None = None
    timeout_seconds: float = 25.0
    tulu_verified: bool = False


class GeminiMultimodalSTTProvider(SpeechToTextProvider):
    """Gemini `generateContent` inline-audio STT adapter with confidence & noise checks."""

    def __init__(
        self,
        config: GeminiSTTConfig,
        *,
        http_client: httpx.Client | None = None,
    ) -> None:
        validated = validate_endpoint_url(config.base_url)
        if config.api_key is None or not config.api_key.get_secret_value().strip():
            raise ValueError("Missing API key for Gemini STT provider.")
        self._config = GeminiSTTConfig(
            model_name=config.model_name.strip() or "gemini-2.5-flash",
            base_url=validated,
            api_key=config.api_key,
            timeout_seconds=config.timeout_seconds,
            tulu_verified=config.tulu_verified,
        )
        self._owns_client = http_client is None
        self._client = http_client or httpx.Client(timeout=config.timeout_seconds)

    @property
    def provider_name(self) -> str:
        return "gemini"

    def get_language_support(self, language_code: str) -> STTLanguageSupport:
        code = (language_code or "").strip().lower()
        if code == "tcy" and not self._config.tulu_verified:
            return STTLanguageSupport(
                language_code="tcy",
                stt_supported=False,
                status_note=(
                    "Tulu speech recognition is unverified on Gemini; please type in "
                    "Tulu/Kannada script or switch voice language to English, Kannada, Malayalam, or Hindi."
                ),
            )
        if code in _VERIFIED_GEMINI_STT_LANGS or (code == "tcy" and self._config.tulu_verified):
            return STTLanguageSupport(
                language_code=code,
                stt_supported=True,
                status_note=f"Gemini multimodal STT configured ({self._config.model_name}; requires internet).",
            )
        return STTLanguageSupport(
            language_code=code,
            stt_supported=False,
            status_note=f"Language '{code}' is not supported for Gemini speech recognition.",
        )

    def transcribe(
        self,
        audio_bytes: bytes,
        *,
        language_hint: str | None = None,
        offline: bool = False,
        mime_type: str = "audio/webm",
    ) -> TranscriptionResult:
        if offline:
            raise SpeechProviderUnavailableError(
                "Gemini speech recognition is unavailable while offline."
            )
        if not audio_bytes:
            raise SpeechProviderUnavailableError("No recorded speech audio was received.")

        hint = (language_hint or "en").strip().lower()
        support = self.get_language_support(hint)
        if not support.stt_supported:
            raise SpeechProviderUnavailableError(support.status_note)

        clean_mime = (mime_type or "audio/webm").split(";", 1)[0].strip().lower()
        audio_b64 = base64.b64encode(audio_bytes).decode("ascii")
        endpoint = f"{self._config.base_url}/models/{self._config.model_name}:generateContent"

        prompt = (
            "Transcribe this maternal healthcare voice recording faithfully.\n"
            f"Preferred language hint: {hint} (supports English 'en', Kannada 'kn', "
            "Malayalam 'ml', Hindi 'hi', and mixed-language code-switching).\n"
            "Rules:\n"
            "- Never invent words, measurements, or names if audio is silent, unclear, or noise-only.\n"
            "- Preserve exact spoken numbers (blood pressure, weight, week counts, IDs).\n"
            "- Return ONLY valid JSON with keys:\n"
            '  {"transcript": string, "detected_language": "en|kn|ml|hi|unknown", '
            '"confidence": number_0_to_1, "is_code_switched": boolean, "noise_or_unclear": boolean}'
        )
        body = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": clean_mime, "data": audio_b64}},
                    ],
                }
            ],
            "generationConfig": {
                "temperature": 0.0,
                "maxOutputTokens": 400,
                "responseMimeType": "application/json",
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
            raise SpeechProviderUnavailableError(
                "Gemini speech recognition timed out. Please retry or type your message."
            ) from exc
        except httpx.HTTPError as exc:
            raise SpeechProviderUnavailableError(
                "Network error contacting Gemini speech recognition."
            ) from exc

        if resp.status_code == 429:
            raise SpeechProviderUnavailableError(
                "Speech service rate limit reached (HTTP 429). Please wait a few seconds or type instead."
            )
        if resp.status_code in (401, 403):
            raise SpeechProviderUnavailableError(
                "Speech provider credentials are unauthorized or invalid."
            )
        if resp.status_code != 200:
            raise SpeechProviderUnavailableError(
                f"Gemini speech recognition service returned HTTP {resp.status_code}."
            )

        try:
            data = resp.json()
            candidates = data.get("candidates") or []
            parts = (candidates[0].get("content") or {}).get("parts") or []
            raw_text = "".join(str(p.get("text") or "") for p in parts).strip()
            cleaned = _JSON_FENCE_RE.sub("", raw_text).strip()
            parsed = json.loads(cleaned)
        except Exception as exc:
            raise SpeechProviderUnavailableError(
                "Gemini speech recognition returned an unreadable payload."
            ) from exc

        transcript = str(parsed.get("transcript") or "").strip()
        noise_flag = bool(parsed.get("noise_or_unclear", False))
        if not transcript or (noise_flag and len(transcript) < 3):
            raise SpeechProviderUnavailableError(
                "No clear speech was detected due to silence or background noise. Please speak closer and retry."
            )

        conf_raw = parsed.get("confidence")
        conf = (
            max(0.0, min(1.0, float(conf_raw)))
            if isinstance(conf_raw, (int, float))
            else None
        )
        if noise_flag and conf is not None:
            conf = min(conf, 0.65)
        elif noise_flag and conf is None:
            conf = 0.60

        detected = str(parsed.get("detected_language") or hint).strip().lower()
        if detected not in ("en", "kn", "ml", "hi"):
            detected = hint if hint in _VERIFIED_GEMINI_STT_LANGS else "en"

        return TranscriptionResult(
            text=transcript,
            language_code=detected,
            confidence=conf,
            is_code_switched=bool(parsed.get("is_code_switched", False)),
        )


def accepts_mime_type_kwarg(provider: SpeechToTextProvider) -> bool:
    """Inspect provider.transcribe signature safely without breaking Stage 1/3.5 mocks."""
    try:
        sig = inspect.signature(provider.transcribe)
        return "mime_type" in sig.parameters
    except (TypeError, ValueError):
        return False
