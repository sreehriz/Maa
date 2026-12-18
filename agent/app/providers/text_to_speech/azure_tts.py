"""Microsoft Azure AI Speech neural Text-to-Speech adapter with native Indian female voices.

Provides strict locale-locked SSML routing:
- Malayalam (`ml`): `ml-IN-SobhanaNeural` (Native Female)
- Kannada (`kn`): `kn-IN-SapnaNeural` (Native Female)
- Hindi (`hi`): `hi-IN-SwaraNeural` (Native Female)
- English (`en`): `en-IN-NeerjaNeural` (Native Indian Female)
- Tulu (`tcy`): Blocked/unverified unless `MOTHER_TTS_TULU_VERIFIED=true`.
"""

from __future__ import annotations

import html
import os
import re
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

_REGION_SANITIZE_RE = re.compile(r"^[a-z0-9-]+$")

_AZURE_FEMALE_VOICES_BY_LANG: dict[str, tuple[str, ...]] = {
    "ml": ("ml-IN-SobhanaNeural",),
    "kn": ("kn-IN-SapnaNeural",),
    "hi": ("hi-IN-SwaraNeural",),
    "en": ("en-IN-NeerjaNeural", "en-IN-NeerjaExpressiveNeural"),
}

_AZURE_LOCALE_BY_LANG: dict[str, str] = {
    "ml": "ml-IN",
    "kn": "kn-IN",
    "hi": "hi-IN",
    "en": "en-IN",
}


@dataclass(frozen=True)
class AzureSpeechTTSConfig:
    """Server-side configuration for Azure AI Speech TTS."""

    region: str = "centralindia"
    base_url: str | None = None
    api_key: SecretStr | None = None
    malayalam_voice_id: str = "ml-IN-SobhanaNeural"
    kannada_voice_id: str = "kn-IN-SapnaNeural"
    hindi_voice_id: str = "hi-IN-SwaraNeural"
    english_voice_id: str = "en-IN-NeerjaNeural"
    timeout_seconds: float = 20.0
    tulu_verified: bool = False


class AzureSpeechTTSProvider(TextToSpeechProvider):
    """Azure Cognitive Services SSML TTS adapter for native regional Indian female voices."""

    def __init__(
        self,
        config: AzureSpeechTTSConfig,
        *,
        http_client: httpx.Client | None = None,
    ) -> None:
        region = (config.region or "centralindia").strip().lower()
        if not _REGION_SANITIZE_RE.match(region):
            raise ValueError("Invalid Azure Speech region identifier.")
        endpoint = (
            validate_endpoint_url(config.base_url)
            if config.base_url
            else f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
        )
        if config.api_key is None or not config.api_key.get_secret_value().strip():
            raise ValueError("Missing API key for Azure AI Speech TTS provider.")

        self._endpoint = endpoint
        self._config = config
        self._owns_client = http_client is None
        self._client = http_client or httpx.Client(timeout=config.timeout_seconds)

    @property
    def provider_name(self) -> str:
        return "azure"

    def resolve_voice_for_language(self, language_code: str, voice_override: str | None = None) -> str:
        code = (language_code or "").strip().lower()
        allowed = _AZURE_FEMALE_VOICES_BY_LANG.get(code, ())
        if voice_override and voice_override.strip() in allowed:
            return voice_override.strip()
        defaults = {
            "ml": self._config.malayalam_voice_id,
            "kn": self._config.kannada_voice_id,
            "hi": self._config.hindi_voice_id,
            "en": self._config.english_voice_id,
        }
        candidate = defaults.get(code, "")
        return candidate if candidate in allowed else (allowed[0] if allowed else "")

    def get_language_support(self, language_code: str) -> TTSLanguageSupport:
        code = (language_code or "").strip().lower()
        if code == "tcy" and not self._config.tulu_verified:
            return TTSLanguageSupport(
                language_code="tcy",
                tts_supported=False,
                available_voices=(),
                status_note="Azure AI Speech does not currently provide a verified native Tulu neural voice.",
            )
        if code in _AZURE_FEMALE_VOICES_BY_LANG:
            voices = _AZURE_FEMALE_VOICES_BY_LANG[code]
            return TTSLanguageSupport(
                language_code=code,
                tts_supported=True,
                available_voices=voices,
                status_note=f"Azure Neural Female TTS ready ({voices[0]}; requires internet).",
            )
        return TTSLanguageSupport(
            language_code=code,
            tts_supported=False,
            available_voices=(),
            status_note=f"Language '{code}' is not configured for Azure Speech synthesis.",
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
            raise TTSProviderUnavailableError("Azure Speech synthesis is unavailable while offline.")
        clean_text = (text or "").strip()
        if not clean_text:
            raise TTSProviderUnavailableError("Empty text cannot be synthesized to speech.")

        code = (language_code or "").strip().lower()
        support = self.get_language_support(code)
        if not support.tts_supported:
            raise TTSProviderUnavailableError(support.status_note)

        locale = _AZURE_LOCALE_BY_LANG[code]
        voice_id = self.resolve_voice_for_language(code, voice_override=voice_override)
        escaped = html.escape(clean_text[:2000], quote=False)

        # Native prosody rate slightly gentle (0.96) without any artificial pitch modification.
        ssml = (
            f"<speak version='1.0' xml:lang='{locale}'>"
            f"<voice name='{voice_id}'>"
            f"<prosody rate='-4%'>{escaped}</prosody>"
            f"</voice></speak>"
        )
        headers = {
            "Ocp-Apim-Subscription-Key": self._config.api_key.get_secret_value().strip(),
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
            "User-Agent": "mother-maternal-assistant",
        }

        try:
            resp = self._client.post(
                self._endpoint,
                headers=headers,
                content=ssml.encode("utf-8"),
                timeout=self._config.timeout_seconds,
            )
        except httpx.TimeoutException as exc:
            raise TTSProviderUnavailableError("Azure speech synthesis timed out.") from exc
        except httpx.HTTPError as exc:
            raise TTSProviderUnavailableError("Network error contacting Azure speech service.") from exc

        if resp.status_code == 429:
            raise TTSProviderUnavailableError("Azure speech rate limit reached (HTTP 429).")
        if resp.status_code in (401, 403):
            raise TTSProviderUnavailableError("Azure speech credentials are invalid or unauthorized.")
        if resp.status_code != 200 or not resp.content:
            raise TTSProviderUnavailableError(f"Azure speech synthesis returned HTTP {resp.status_code}.")

        return SynthesisResult(
            audio_bytes=resp.content,
            mime_type="audio/mpeg",
            language_code=code,
            voice_id=voice_id,
        )


def build_azure_tts_config_from_env(environ: dict[str, str] | None = None) -> AzureSpeechTTSConfig | None:
    env = os.environ if environ is None else environ
    api_key = env.get("MOTHER_AZURE_SPEECH_KEY", "").strip() or env.get("MOTHER_TTS_API_KEY", "").strip()
    if not api_key:
        return None
    region = env.get("MOTHER_AZURE_SPEECH_REGION", "").strip() or "centralindia"
    return AzureSpeechTTSConfig(
        region=region,
        base_url=env.get("MOTHER_TTS_BASE_URL", "").strip() or None,
        api_key=SecretStr(api_key),
        malayalam_voice_id=env.get("MOTHER_TTS_VOICE_ML", "").strip() or "ml-IN-SobhanaNeural",
        kannada_voice_id=env.get("MOTHER_TTS_VOICE_KN", "").strip() or "kn-IN-SapnaNeural",
        hindi_voice_id=env.get("MOTHER_TTS_VOICE_HI", "").strip() or "hi-IN-SwaraNeural",
        english_voice_id=env.get("MOTHER_TTS_VOICE_EN", "").strip() or "en-IN-NeerjaNeural",
        tulu_verified=env.get("MOTHER_TTS_TULU_VERIFIED", "").strip().lower() == "true",
    )
