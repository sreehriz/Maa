/**
 * Conversational AI 2.0 Sub-stage B Frontend Voice & Speech Normalization Tests.
 * Covers Markdown removal, asterisk handling, sentence chunking, female voice selection,
 * and natural language speech transforms.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  normalizeTextForSpeech,
  splitIntoSpeechChunks,
} from '../../src/utils/speechNormalizer.ts';
import {
  DEFAULT_VOICE_SETTINGS,
  PREFERRED_FEMALE_PITCH,
  resolveConfiguredVoiceForLanguage,
  selectPreferredFemaleVoice,
} from '../../src/services/voiceSessionService.ts';
import {
  extractCompletedSpeechPhrases,
  StreamingSpeechQueue,
} from '../../src/utils/streamingSpeechQueue.ts';
import {
  computeAudioFrameRms,
  evaluateVadFrame,
} from '../../src/utils/audioVadRecorder.ts';

test('01. Markdown symbols, asterisks, headings, and lists normalize cleanly for TTS', () => {
  const md = [
    '### Care Summary',
    '**Patient ID:** P040',
    '- **Gestational Age:** 39 weeks',
    '- **BP:** 120/80 mmHg on 2026-12-25',
    'Verified Read',
  ].join('\n');

  const spoken = normalizeTextForSpeech(md, { languageCode: 'en' });
  assert.equal(spoken.includes('*'), false);
  assert.equal(spoken.includes('#'), false);
  assert.equal(spoken.includes('Verified Read'), false);
  assert.match(spoken, /Care Summary\./);
  assert.match(spoken, /Patient ID: P040\./);
  assert.match(spoken, /120 over 80 mmHg/);
  assert.match(spoken, /2026-12-25/);
});

test('02. Code blocks, URLs, JSON payloads are excluded while links keep spoken text', () => {
  const md = [
    'Read [Mother Care Guide](https://nhm.gov.in/care) or visit https://example.org.',
    '```json',
    '{"patient_id": "P001", "internal": true}',
    '```',
    'Keep taking regular rest.',
  ].join('\n');

  const spoken = normalizeTextForSpeech(md);
  assert.equal(spoken.includes('https://'), false);
  assert.equal(spoken.includes('```'), false);
  assert.equal(spoken.includes('internal'), false);
  assert.match(spoken, /Read Mother Care Guide/);
  assert.match(spoken, /Keep taking regular rest\./);
});

test('03. Long responses cap spoken sentences & chunk cleanly for sentence pauses', () => {
  const longText = Array.from(
    { length: 12 },
    (_, i) => `Guidance point ${i + 1} supports healthy pregnancy checks.`
  ).join(' ');

  const spoken = normalizeTextForSpeech(longText, { maxSpokenSentences: 5 });
  assert.equal(spoken.includes('Guidance point 10'), false);
  assert.match(spoken, /Full details are shown on your screen\./);

  const chunks = splitIntoSpeechChunks(spoken, 140);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 160));
});

test('04. Select preferred female neural voice (en-IN & native Indian locales over male voices)', () => {
  const enVoices = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
    { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' },
  ];
  const chosenEn = selectPreferredFemaleVoice(enVoices, 'en-IN');
  assert.equal(chosenEn?.name, 'Microsoft Neerja Online (Natural) - English (India)');

  const mlVoices = [
    { name: 'Microsoft Midhun Online (Natural) - Malayalam (India)', lang: 'ml-IN' },
    { name: 'Microsoft Sobhana Online (Natural) - Malayalam (India)', lang: 'ml-IN' },
  ];
  const chosenMl = selectPreferredFemaleVoice(mlVoices, 'ml-IN');
  assert.equal(chosenMl?.name, 'Microsoft Sobhana Online (Natural) - Malayalam (India)');

  const hiVoices = [
    { name: 'Microsoft Madhur - Hindi (India)', lang: 'hi-IN' },
    { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' },
  ];
  const chosenHi = selectPreferredFemaleVoice(hiVoices, 'hi-IN');
  assert.equal(chosenHi?.name, 'Microsoft Swara Online (Natural) - Hindi (India)');
});

test('05. Never substitute English female voice for Malayalam or Kannada & keep natural 1.0 pitch', () => {
  assert.equal(PREFERRED_FEMALE_PITCH, 1.0);
  const onlyEnglishVoices = [
    { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' },
    { name: 'Microsoft Zira Desktop - English (United States)', lang: 'en-US' },
  ];
  assert.equal(selectPreferredFemaleVoice(onlyEnglishVoices, 'ml-IN'), null);
  assert.equal(selectPreferredFemaleVoice(onlyEnglishVoices, 'kn-IN'), null);

  const knVoices = [
    { name: 'Microsoft Gagan Online (Natural) - Kannada (India)', lang: 'kn-IN' },
    { name: 'Microsoft Sapna Online (Natural) - Kannada (India)', lang: 'kn-IN' },
  ];
  assert.equal(
    selectPreferredFemaleVoice([...onlyEnglishVoices, ...knVoices], 'kn-IN')?.name,
    'Microsoft Sapna Online (Natural) - Kannada (India)'
  );
});

test('06. Malayalam & Kannada Markdown emphasis & per-language female voice settings resolve cleanly', () => {
  const mlMd = '### ഗർഭകാല പരിശോധന\n**അടുത്ത സന്ദർശനം:** *നാളെ* രാവിലെ 10 മണിക്ക്.\n- **ബിപി:** 120/80 mmHg';
  const knMd = '### ಗರ್ಭಿಣಿ ಆರೈಕೆ\n**ಮುಂದಿನ ಭೇಟಿ:** *ನಾಳೆ* ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ.\n- **ರಕ್ತದೊತ್ತಡ:** 120/80 mmHg';

  const mlSpoken = normalizeTextForSpeech(mlMd, { languageCode: 'ml' });
  const knSpoken = normalizeTextForSpeech(knMd, { languageCode: 'kn' });
  assert.equal(mlSpoken.includes('*'), false);
  assert.equal(mlSpoken.includes('#'), false);
  assert.match(mlSpoken, /നാളെ/);
  assert.equal(knSpoken.includes('*'), false);
  assert.equal(knSpoken.includes('#'), false);
  assert.match(knSpoken, /ನಾಳೆ/);

  const settings = {
    ...DEFAULT_VOICE_SETTINGS,
    malayalamVoiceId: 'ml-IN-SobhanaNeural',
    kannadaVoiceId: 'Kore',
  };
  const caps = {
    backend_stt_configured: true,
    backend_tts_configured: true,
    tts_provider: 'gemini',
    offline_voice_supported: false,
    languages: [
      {
        code: 'ml' as const,
        english_name: 'Malayalam',
        stt_supported: true,
        stt_note: 'ready',
        tts_supported: true,
        tts_note: 'ready',
        available_voices: ['Aoede', 'Kore', 'Zephyr'],
        default_voice_id: 'Aoede',
      },
      {
        code: 'kn' as const,
        english_name: 'Kannada',
        stt_supported: true,
        stt_note: 'ready',
        tts_supported: true,
        tts_note: 'ready',
        available_voices: ['Kore', 'Aoede', 'Zephyr'],
        default_voice_id: 'Kore',
      },
      {
        code: 'tcy' as const,
        english_name: 'Tulu',
        stt_supported: false,
        stt_note: 'unverified',
        tts_supported: false,
        tts_note: 'unverified',
        available_voices: [],
        default_voice_id: null,
      },
    ],
  };
  assert.equal(resolveConfiguredVoiceForLanguage('ml', settings, caps), 'Aoede');
  assert.equal(resolveConfiguredVoiceForLanguage('kn', settings, caps), 'Kore');
  assert.equal(resolveConfiguredVoiceForLanguage('tcy', settings, caps), undefined);
});

test('07. Streaming phrase extraction & StreamingSpeechQueue strict order + cancellation', async () => {
  const first = extractCompletedSpeechPhrases('Eat iron-rich foods. Keep ');
  assert.deepEqual(first.phrases, ['Eat iron-rich foods.']);
  assert.equal(first.remainder, 'Keep ');

  const second = extractCompletedSpeechPhrases(first.remainder + 'taking **folic acid** daily. Next');
  assert.deepEqual(second.phrases, ['Keep taking **folic acid** daily.']);
  assert.equal(second.remainder, 'Next');

  const synthCalls: string[] = [];
  let finished = false;
  const queue = new StreamingSpeechQueue({
    synthesizeFn: async (text) => {
      synthCalls.push(text);
      return { audioBase64: 'UklGRg==', mimeType: 'audio/wav', voiceId: 'ml-IN-SobhanaNeural' };
    },
    onAudioFinished: () => {
      finished = true;
    },
  });
  queue.setLanguageCode('ml');
  queue.pushDelta('**Eat** iron foods. ');
  queue.pushDelta('Visit clinic next week');
  queue.finalize();

  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(synthCalls, ['Eat iron foods.', 'Visit clinic next week.']);
  assert.equal(finished, true);

  // Cancellation ignores trailing unfinalized chunks
  const cancelledCalls: string[] = [];
  const cancelQueue = new StreamingSpeechQueue({
    synthesizeFn: async (text) => {
      cancelledCalls.push(text);
      return { audioBase64: 'UklGRg==', mimeType: 'audio/wav', voiceId: 'Aoede' };
    },
  });
  cancelQueue.pushDelta('First phrase. ');
  cancelQueue.cancel();
  cancelQueue.pushDelta('Should never be spoken.');
  cancelQueue.finalize();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(cancelledCalls, ['First phrase.']);
});

test('08. VAD RMS calculation & adaptive pause end-of-speech avoids premature cutoff', () => {
  // Silent frame (all 128) -> ~0 RMS
  const quiet = computeAudioFrameRms([128, 128, 128, 128]);
  assert.equal(quiet, 0);

  // Loud speech frame -> strong RMS
  const loud = computeAudioFrameRms([200, 56, 200, 56]);
  assert.ok(loud > 0.4);

  const startedAt = 1000;
  let state = { speechDetected: false, noiseFloor: 0.015, lastSpeechAtMs: 0 };

  // Frame 1: user starts speaking at t=1200ms
  const r1 = evaluateVadFrame(state, loud, 1200, startedAt, {
    minRecordingMsBeforeAutoStop: 1000,
    silenceHangoverMs: 1500,
  });
  state = r1.nextState;
  assert.equal(r1.isSpeechActive, true);
  assert.equal(r1.shouldAutoStop, false);

  // Frame 2: brief 500ms pause mid-sentence at t=1700ms -> MUST NOT prematurely stop
  const r2 = evaluateVadFrame(state, quiet, 1700, startedAt, {
    minRecordingMsBeforeAutoStop: 1000,
    silenceHangoverMs: 1500,
  });
  state = r2.nextState;
  assert.equal(r2.shouldAutoStop, false);

  // Frame 3: sustained 1600ms silence after speech stops at t=2800ms -> auto-stops cleanly
  const r3 = evaluateVadFrame(state, quiet, 2800, startedAt, {
    minRecordingMsBeforeAutoStop: 1000,
    silenceHangoverMs: 1500,
  });
  assert.equal(r3.shouldAutoStop, true);
});
