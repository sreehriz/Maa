import assert from 'node:assert/strict';
import test from 'node:test';

import {
  evaluateVoiceAvailability,
  resolveSpeechLocale,
  selectMatchingBrowserVoice,
  transcriptContainsClinicalValues,
} from '../../src/services/voiceSessionService.ts';
import { MotherAssistantApiClient } from '../../src/services/assistantApiClient.ts';
import type { VoiceCapabilitiesResponse } from '../../src/types/assistant.ts';

const MOCK_UNCONFIGURED_CAPS: VoiceCapabilitiesResponse = {
  backend_stt_configured: false,
  backend_tts_configured: false,
  offline_voice_supported: false,
  languages: [
    {
      code: 'en',
      english_name: 'English',
      stt_supported: false,
      stt_note: 'Unconfigured',
      tts_supported: false,
      tts_note: 'Unconfigured',
    },
    {
      code: 'tcy',
      english_name: 'Tulu',
      stt_supported: false,
      stt_note: 'Unverified',
      tts_supported: false,
      tts_note: 'Unverified',
    },
  ],
};

test('01. Resolve speech locales cleanly and mark Tulu (tcy) unverified', () => {
  assert.equal(resolveSpeechLocale('en'), 'en-IN');
  assert.equal(resolveSpeechLocale('kn'), 'kn-IN');
  assert.equal(resolveSpeechLocale('ml'), 'ml-IN');
  assert.equal(resolveSpeechLocale('hi'), 'hi-IN');
  assert.equal(resolveSpeechLocale('tcy'), null);
});

test('02. Detect spoken clinical numbers/IDs to trigger mandatory transcript confirmation', () => {
  assert.equal(transcriptContainsClinicalValues('My blood pressure was 130/85 today'), true);
  assert.equal(transcriptContainsClinicalValues('Log visit for P001 weight 58.4 kg'), true);
  assert.equal(transcriptContainsClinicalValues('When is my next routine checkup?'), false);
});

test('03. Offline and Tulu voice availability report honest unavailability', () => {
  const offline = evaluateVoiceAvailability({
    language: 'en',
    isOnline: false,
    backendCaps: MOCK_UNCONFIGURED_CAPS,
    hasBrowserMediaRecorder: true,
    hasBrowserSpeechRecognition: true,
    hasBrowserSpeechSynthesis: true,
  });
  assert.equal(offline.canRecord, false);
  assert.equal(offline.canSpeak, false);
  assert.match(offline.reason ?? '', /offline/i);

  const tulu = evaluateVoiceAvailability({
    language: 'tcy',
    isOnline: true,
    backendCaps: MOCK_UNCONFIGURED_CAPS,
    hasBrowserMediaRecorder: true,
    hasBrowserSpeechRecognition: true,
    hasBrowserSpeechSynthesis: true,
  });
  assert.equal(tulu.canRecord, false);
  assert.equal(tulu.canSpeak, false);
  assert.match(tulu.reason ?? '', /Tulu/i);
});

test('04. MotherAssistantApiClient voice methods handle offline honestly without fake audio', async () => {
  const client = new MotherAssistantApiClient({
    isOfflineFn: () => true,
  });
  const tr = await client.transcribeAudio({
    actor: { role: 'MOTHER', actorId: 'P001' },
    audioBase64: 'AAAA',
    languageHint: 'en',
  });
  assert.equal(tr.status, 'unavailable');
  assert.match(tr.error_detail ?? '', /offline/i);

  const sy = await client.synthesizeSpeech({
    actor: { role: 'MOTHER', actorId: 'P001' },
    text: 'Hello',
    languageCode: 'en',
  });
  assert.equal(sy.status, 'unavailable');
  assert.match(sy.error_detail ?? '', /offline/i);
});

test('05. Browser voice matching handles native locales and missing voice packs cleanly', () => {
  const sampleVoices = [
    { name: 'English India', lang: 'en-IN' },
    { name: 'Hindi India', lang: 'hi-IN' },
  ];
  assert.equal(selectMatchingBrowserVoice(sampleVoices, 'en-IN')?.name, 'English India');
  assert.equal(selectMatchingBrowserVoice(sampleVoices, 'hi-IN')?.name, 'Hindi India');
  assert.equal(selectMatchingBrowserVoice(sampleVoices, 'kn-IN'), null);
  assert.equal(selectMatchingBrowserVoice(sampleVoices, 'ml-IN'), null);
});
