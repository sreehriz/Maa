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
  VoiceSettingsPreferences,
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

export const PREFERRED_CONVERSATIONAL_RATE_DEFAULT = 0.96;
// Keep neutral pitch (1.0): never artificially shift pitch; select an authentic native female voice model.
export const PREFERRED_FEMALE_PITCH = 1.0;
export const INTER_SENTENCE_PAUSE_MS = 240;

export interface VoiceModelOption {
  id: string;
  label: string;
  providerHint: string;
}

export const DEFAULT_FEMALE_VOICE_OPTIONS: readonly VoiceModelOption[] = [
  { id: 'en-IN-NeerjaNeural', label: 'Neerja Neural — Warm Indian English Female', providerHint: 'edge_neural' },
  { id: 'Aoede', label: 'Aoede — Warm & Gentle Female (Gemini)', providerHint: 'gemini' },
  { id: 'Kore', label: 'Kore — Clear & Steady Female (Gemini)', providerHint: 'gemini' },
  { id: 'Zephyr', label: 'Zephyr — Bright & Reassuring Female (Gemini)', providerHint: 'gemini' },
];

export const MALAYALAM_FEMALE_VOICE_OPTIONS: readonly VoiceModelOption[] = [
  { id: 'ml-IN-SobhanaNeural', label: 'Sobhana Neural — Native Malayalam Female', providerHint: 'edge_neural' },
  { id: 'Aoede', label: 'Aoede — Native Malayalam Neural (Gemini)', providerHint: 'gemini' },
  { id: 'Kore', label: 'Kore — Clear Malayalam Female (Gemini)', providerHint: 'gemini' },
  { id: 'ml-IN-Chirp3-HD-Aoede', label: 'Chirp 3 HD Aoede — Malayalam Female (Google Cloud)', providerHint: 'google_cloud' },
  { id: 'ml-IN-Wavenet-C', label: 'WaveNet C — Malayalam Female (Google Cloud)', providerHint: 'google_cloud' },
];

export const KANNADA_FEMALE_VOICE_OPTIONS: readonly VoiceModelOption[] = [
  { id: 'kn-IN-SapnaNeural', label: 'Sapna Neural — Native Kannada Female', providerHint: 'edge_neural' },
  { id: 'Kore', label: 'Kore — Clear Kannada Female (Gemini)', providerHint: 'gemini' },
  { id: 'Aoede', label: 'Aoede — Warm Kannada Neural (Gemini)', providerHint: 'gemini' },
  { id: 'kn-IN-Chirp3-HD-Aoede', label: 'Chirp 3 HD Aoede — Kannada Female (Google Cloud)', providerHint: 'google_cloud' },
  { id: 'kn-IN-Wavenet-A', label: 'WaveNet A — Kannada Female (Google Cloud)', providerHint: 'google_cloud' },
];

export const DEFAULT_VOICE_SETTINGS: VoiceSettingsPreferences = {
  voicePlaybackEnabled: true,
  autoDetectLanguage: true,
  defaultVoiceId: 'en-IN-NeerjaNeural',
  malayalamVoiceId: 'ml-IN-SobhanaNeural',
  kannadaVoiceId: 'kn-IN-SapnaNeural',
  speechRate: 1.0,
};

const VOICE_SETTINGS_STORAGE_KEY = 'mother.voice.settings.v1';

export function loadVoiceSettings(): VoiceSettingsPreferences {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_VOICE_SETTINGS };
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<VoiceSettingsPreferences>;
    const rate = parsed.speechRate === 0.85 || parsed.speechRate === 1.15 ? parsed.speechRate : 1.0;
    return {
      voicePlaybackEnabled:
        typeof parsed.voicePlaybackEnabled === 'boolean' ? parsed.voicePlaybackEnabled : true,
      autoDetectLanguage:
        typeof parsed.autoDetectLanguage === 'boolean' ? parsed.autoDetectLanguage : true,
      defaultVoiceId:
        typeof parsed.defaultVoiceId === 'string' && parsed.defaultVoiceId.trim()
          ? parsed.defaultVoiceId.trim()
          : DEFAULT_VOICE_SETTINGS.defaultVoiceId,
      malayalamVoiceId:
        typeof parsed.malayalamVoiceId === 'string' && parsed.malayalamVoiceId.trim()
          ? parsed.malayalamVoiceId.trim()
          : DEFAULT_VOICE_SETTINGS.malayalamVoiceId,
      kannadaVoiceId:
        typeof parsed.kannadaVoiceId === 'string' && parsed.kannadaVoiceId.trim()
          ? parsed.kannadaVoiceId.trim()
          : DEFAULT_VOICE_SETTINGS.kannadaVoiceId,
      speechRate: rate,
    };
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function saveVoiceSettings(settings: VoiceSettingsPreferences): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota failures
  }
}

/**
 * Resolve the configured female voice ID for the target language without substituting
 * another language's voice profile.
 */
export function resolveConfiguredVoiceForLanguage(
  languageCode: AssistantLanguageCode,
  settings: VoiceSettingsPreferences,
  backendCaps: VoiceCapabilitiesResponse | null
): string | undefined {
  if (languageCode === 'tcy') return undefined;
  const langMeta = backendCaps?.languages.find((l) => l.code === languageCode);
  const available = langMeta?.available_voices ?? [];

  let desired: string;
  if (languageCode === 'ml') {
    desired = settings.malayalamVoiceId;
  } else if (languageCode === 'kn') {
    desired = settings.kannadaVoiceId;
  } else {
    desired = settings.defaultVoiceId;
  }

  if (available.length > 0) {
    if (available.includes(desired)) return desired;
    return langMeta?.default_voice_id ?? available[0];
  }
  return desired || undefined;
}

const FEMALE_NEURAL_VOICE_HINTS = [
  'neerja',
  'heera',
  'swara',
  'sapna',
  'sobhana',
  'kalpana',
  'shruti',
  'aditi',
  'raveena',
  'kajal',
  'lekha',
  'veena',
  'vani',
  'priya',
  'aria',
  'jenny',
  'sonia',
  'libby',
  'samantha',
  'karen',
  'victoria',
  'serena',
  'female',
  'woman',
];

const NATURAL_NEURAL_HINTS = ['natural', 'neural', 'online', 'google'];

const MALE_VOICE_HINTS = [
  'ravi',
  'prabhat',
  'madhur',
  'gagan',
  'midhun',
  'hemant',
  'david',
  'mark',
  'george',
  'daniel',
  'alex',
  'guy',
  'ryan',
  'thomas',
  'arjun',
  'male',
];

export interface BrowserVoiceLike {
  lang: string;
  name?: string;
}

function scoreBrowserVoice<T extends BrowserVoiceLike>(
  voice: T,
  targetLocale: string
): number {
  const vLang = (voice.lang || '').trim().toLowerCase();
  const vName = (voice.name || '').trim().toLowerCase();
  const cleanTarget = targetLocale.trim().toLowerCase();
  const targetBase = cleanTarget.split('-')[0];

  if (!vLang) return -1000;
  let score = 0;

  if (vLang === cleanTarget) {
    score += 120;
  } else if (vLang.startsWith(`${targetBase}-`) || vLang === targetBase) {
    score += targetBase === 'en' && vLang === 'en-in' ? 115 : 70;
  } else {
    return -1000;
  }

  // Prefer natural/neural voices & female voice profiles (and strongly penalize male voices)
  if (NATURAL_NEURAL_HINTS.some((hint) => vName.includes(hint))) {
    score += 45;
  }
  if (FEMALE_NEURAL_VOICE_HINTS.some((hint) => vName.includes(hint))) {
    score += 80;
  }
  if (MALE_VOICE_HINTS.some((hint) => new RegExp(`\\b${hint}\\b`, 'i').test(vName))) {
    score -= 90;
  }
  // Extra boost for Indian regional/English accent matches
  if (vLang.endsWith('-in')) {
    score += 25;
  }

  return score;
}

/**
 * Selects the highest-ranked natural female voice for `locale` (preferring en-IN for English
 * and native Microsoft/Google female neural voices where available).
 */
export function selectPreferredFemaleVoice<T extends BrowserVoiceLike>(
  voices: readonly T[],
  locale: string
): T | null {
  let best: T | null = null;
  let bestScore = -100;
  for (const voice of voices) {
    const score = scoreBrowserVoice(voice, locale);
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return best;
}

/** Backward-compatible voice matcher delegating to natural female voice ranking. */
export function selectMatchingBrowserVoice<T extends BrowserVoiceLike>(
  voices: readonly T[],
  locale: string
): T | null {
  return selectPreferredFemaleVoice(voices, locale);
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
