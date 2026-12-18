"""Google Cloud Text-to-Speech v1 REST adapter for Malayalam and Kannada female voices.

Configured per official voice availability:
- Malayalam (`ml`): `ml-IN-Chirp3-HD-Aoede`, `ml-IN-Wavenet-C` (Female)
- Kannada (`kn`): `kn-IN-Chirp3-HD-Aoede`, `kn-IN-Wavenet-A`, `kn-IN-Wavenet-C` (Female)
- Hindi (`hi`): `hi-IN-Neural2-A`, `hi-IN-Wavenet-D` (Female)
- English (`en`): `en-IN-Neural2-A`, `en-IN-Wavenet-D` (Indian Female)
- Tulu (`tcy`): Unverified / unavailable.
"""

from __future__ import annotations

import base64
import os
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

_DEFAULT_GCLOUD_TTS_ENDPOINT = "https://texttospeech.googleapis.com/v1/text:synthesize"

_GCLOUD_FEMALE_VOICES_BY_LANG: dict[str, tuple[str, ...]] = {
    "ml": ("ml-IN-Chirp3-HD-Aoede", "ml-IN-Wavenet-C"),
    "kn": ("kn-IN-Chirp3-HD-Aoede", "kn-IN-Wavenet-A", "kn-IN-Wavenet-C"),
    "hi": ("hi-IN-Neural2-A", "hi-IN-Wavenet-D"),
    "en": ("en-IN-Neural2-A", "en-IN-Wavenet-D"),
}

_GCLOUD_LOCALE_BY_LANG: dict[str, str] = {
    "ml": "ml-IN",
    "kn": "kn-IN",
    "hi": "hi-IN",
    "en": "en-IN",
}


@dataclass(frozen=True)
class GoogleCloudTTSConfig:
    """Server-side configuration for Google Cloud Text-to-Speech API."""

    endpoint_url: str = _DEFAULT_GCLOUD_TTS_ENDPOINT
    api_key: SecretStr | None = None
    malayalam_voice_id: str = "ml-IN-Chirp3-HD-Aoede"
    kannada_voice_id: str = "kn-IN-Chirp3-HD-Aoede"
    hindi_voice_id: str = "hi-IN-Neural2-A"
    english_voice_id: str = "en-IN-Neural2-A"
    speaking_rate: float = 0.96
    timeout_seconds: float = 20.0
    tulu_verified: bool = False


class GoogleCloudTTSProvider(TextToSpeechProvider):
    """Google Cloud Text-to-Speech REST adapter locking strictly to locale-appropriate female models."""

    def __init__(
        self,
        config: GoogleCloudTTSConfig,
        *,
        http_client: httpx.Client | None = None,
    ) -> None:
        endpoint = validate_endpoint_url(config.endpoint_url)
        if config.api_key is None or not config.api_key.get_secret_value().strip():
            raise ValueError("Missing API key for Google Cloud TTS provider.")
        self._endpoint = endpoint
        self._config = config
        self._owns_client = http_client is None
        self._client = http_client or httpx.Client(timeout=config.timeout_seconds)

    @property
    def provider_name(self) -> str:
        return "google_cloud"

    def resolve_voice_for_language(self, language_code: str, voice_override: str | None = None) -> str:
        code = (language_code or "").strip().lower()
        allowed = _GCLOUD_FEMALE_VOICES_BY_LANG.get(code, ())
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
                status_note="Google Cloud TTS does not offer a verified native Tulu voice.",
            )
        if code in _GCLOUD_FEMALE_VOICES_BY_LANG:
            voices = _GCLOUD_FEMALE_VOICES_BY_LANG[code]
            return TTSLanguageSupport(
                language_code=code,
                tts_supported=True,
                available_voices=voices,
                status_note=f"Google Cloud Female TTS configured ({voices[0]}; requires internet).",
            )
        return TTSLanguageSupport(
            language_code=code,
            tts_supported=False,
            available_voices=(),
            status_note=f"Language '{code}' is not configured for Google Cloud TTS.",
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
            raise TTSProviderUnavailableError("Google Cloud TTS is unavailable while offline.")
        clean_text = (text or "").strip()
        if not clean_text:
            raise TTSProviderUnavailableError("Empty text cannot be synthesized to speech.")

        code = (language_code or "").strip().lower()
        support = self.get_language_support(code)
        if not support.tts_supported:
            raise TTSProviderUnavailableError(support.status_note)

        locale = _GCLOUD_LOCALE_BY_LANG[code]
        voice_id = self.resolve_voice_for_language(code, voice_override=voice_override)

        # Keep natural female pitch (0.0) without artificial frequency distortion.
        payload = {
            "input": {"text": clean_text[:2000]},
            "voice": {
                "languageCode": locale,
                "name": voice_id,
                "ssmlGender": "FEMALE",
            },
            "audioConfig": {
                "audioEncoding": "MP3",
                "speakingRate": self._config.speaking_rate,
                "pitch": 0.0,
            },
        }
        headers = {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": self._config.api_key.get_secret_value().strip(),
        }

        try:
            resp = self._client.post(
                self._endpoint,
                headers=headers,
                json=payload,
                timeout=self._config.timeout_seconds,
            )
        except httpx.TimeoutException as exc:
            raise TTSProviderUnavailableError("Google Cloud speech synthesis timed out.") from exc
        except httpx.HTTPError as exc:
            raise TTSProviderUnavailableError("Network error contacting Google Cloud TTS.") from exc

        if resp.status_code == 429:
            raise TTSProviderUnavailableError("Google Cloud TTS rate limit reached (HTTP 429).")
        if resp.status_code in (401, 403):
            raise TTSProviderUnavailableError("Google Cloud TTS credentials are unauthorized or API is not enabled.")
        if resp.status_code != 200:
            raise TTSProviderUnavailableError(f"Google Cloud TTS returned HTTP {resp.status_code}.")

        try:
            encoded = resp.json().get("audioContent") or ""
            audio_bytes = base64.b64decode(encoded)
        except Exception as exc:
            raise TTSProviderUnavailableError("Google Cloud TTS returned unreadable audio content.") from exc

        if not audio_bytes:
            raise TTSProviderUnavailableError("Google Cloud TTS produced empty audio.")

        return SynthesisResult(
            audio_bytes=audio_bytes,
            mime_type="audio/mpeg",
            language_code=code,
            voice_id=voice_id,
        )


def build_google_cloud_tts_config_from_env(environ: dict[str, str] | None = None) -> GoogleCloudTTSConfig | None:
    env = os.environ if environ is None else environ
    api_key = env.get("MOTHER_GOOGLE_CLOUD_TTS_API_KEY", "").strip() or env.get("MOTHER_TTS_API_KEY", "").strip()
    if not api_key:
        return None
    return GoogleCloudTTSConfig(
        endpoint_url=env.get("MOTHER_TTS_BASE_URL", "").strip() or _DEFAULT_GCLOUD_TTS_ENDPOINT,
        api_key=SecretStr(api_key),
        malayalam_voice_id=env.get("MOTHER_TTS_VOICE_ML", "").strip() or "ml-IN-Chirp3-HD-Aoede",
        kannada_voice_id=env.get("MOTHER_TTS_VOICE_KN", "").strip() or "kn-IN-Chirp3-HD-Aoede",
        hindi_voice_id=env.get("MOTHER_TTS_VOICE_HI", "").strip() or "hi-IN-Neural2-A",
        english_voice_id=env.get("MOTHER_TTS_VOICE_EN", "").strip() or "en-IN-Neural2-A",
        tulu_verified=env.get("MOTHER_TTS_TULU_VERIFIED", "").strip().lower() == "true",
    )
