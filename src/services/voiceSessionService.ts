/**
 * Stage 3.5 Provider-Independent Voice Session Helper & Clinical Uncertainty Checks.
 *
 * Guarantees:
 * - Never records continuously in background; requires explicit user action.
 * - Never claims Tulu voice support or offline cloud speech support.
 * - Flags clinical values/digits in transcripts for user confirmation before sending.
 */

import type {
  AssistantLanguageCode,
  VoiceCapabilitiesResponse,
} from '@/types/assistant';

const BCP47_BY_LANGUAGE: Record<AssistantLanguageCode, string | null> = {
  en: 'en-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  hi: 'hi-IN',
  // Tulu lacks a standardized/verified SpeechRecognition or TTS voice tag.
  tcy: null,
};

const CLINICAL_VALUE_PATTERN =
  /\b(?:\d{2,3}\s*\/\s*\d{2,3}|\d+(?:\.\d+)?\s*(?:kg|mmhg|mg|weeks?|g\/dl)|p\d{2,5})\b/i;

export interface VoiceAvailabilitySummary {
  canRecord: boolean;
  canSpeak: boolean;
  reason?: string;
}

export type SpeechPlaybackRate = 0.85 | 1.0 | 1.15;

export function selectMatchingBrowserVoice<T extends { lang: string }>(
  voices: readonly T[],
  locale: string
): T | null {
  const clean = locale.toLowerCase();
  const base = clean.split('-')[0];
  const exact = voices.find((v) => v.lang.toLowerCase() === clean);
  if (exact) return exact;
  return voices.find((v) => v.lang.toLowerCase().startsWith(`${base}-`) || v.lang.toLowerCase() === base) ?? null;
}

export function resolveSpeechLocale(code: AssistantLanguageCode): string | null {
  return BCP47_BY_LANGUAGE[code] ?? null;
}

export function transcriptContainsClinicalValues(text: string): boolean {
  return CLINICAL_VALUE_PATTERN.test(text);
}

export function evaluateVoiceAvailability(params: {
  language: AssistantLanguageCode;
  isOnline: boolean;
  backendCaps: VoiceCapabilitiesResponse | null;
  hasBrowserMediaRecorder: boolean;
  hasBrowserSpeechRecognition: boolean;
  hasBrowserSpeechSynthesis: boolean;
}): VoiceAvailabilitySummary {
  if (!params.isOnline) {
    return {
      canRecord: false,
      canSpeak: false,
      reason:
        'Voice input and speech synthesis require internet connectivity when using cloud speech providers. You can continue typing while offline.',
    };
  }

  if (params.language === 'tcy') {
    const backendTuluStt =
      params.backendCaps?.languages.find((l) => l.code === 'tcy')?.stt_supported ?? false;
    const backendTuluTts =
      params.backendCaps?.languages.find((l) => l.code === 'tcy')?.tts_supported ?? false;
    if (!backendTuluStt && !backendTuluTts) {
      return {
        canRecord: false,
        canSpeak: false,
        reason:
          'Tulu voice recognition and synthesis are unverified and unavailable. Please type in Tulu/Kannada script or switch voice language to English, Kannada, Malayalam, or Hindi.',
      };
    }
  }

  const langMeta = params.backendCaps?.languages.find((l) => l.code === params.language);
  const sttReady =
    Boolean(langMeta?.stt_supported && params.hasBrowserMediaRecorder) ||
    params.hasBrowserSpeechRecognition;
  const ttsReady = Boolean(langMeta?.tts_supported) || params.hasBrowserSpeechSynthesis;

  if (!sttReady && !ttsReady) {
    return {
      canRecord: false,
      canSpeak: false,
      reason:
        'No speech provider or browser Web Speech engine is available in this runtime. Please use text chat.',
    };
  }

  return {
    canRecord: sttReady,
    canSpeak: ttsReady,
  };
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read recorded audio bytes.'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

export function base64ToAudioObjectUrl(base64Audio: string, mimeType: string): string {
  const binary = atob(base64Audio);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
  return URL.createObjectURL(blob);
}
