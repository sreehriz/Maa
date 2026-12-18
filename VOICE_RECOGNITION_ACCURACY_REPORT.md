# MOTHER — Voice Recognition Accuracy, VAD & Domain Vocabulary Report

**Date:** 2026-12-18

---

## 1. Speech Recognition & Acoustic Improvements Implemented

1. **Maternal Healthcare Vocabulary Priming & Post-Processing (`agent/app/voice/maternal_vocab.py`):**
   - Defined `MATERNAL_STT_VOCABULARY_TERMS` covering English + transliterated + Indian maternal care terms (`ASHA`, `ANC`, `EDD`, `PHC`, `Sub-Centre`, `haemoglobin`, `iron folic acid`, `pre-eclampsia`, `blurred vision`, `reduced fetal movement`, `systolic`, `diastolic`).
   - Added `postprocess_maternal_transcript()` to normalize common misheard domain terms (e.g., `"anti natal"` -> `"antenatal"`, `"hamo globin"` -> `"haemoglobin"`) **only** when recognition confidence is high (`>= 0.78`), while **preserving all spoken digits, dates, patient IDs, and clinical numbers verbatim**.
2. **Spoken Vital Confirmation Gate (`detect_spoken_bp_reading`, `voice_session_manager.py`):**
   - Extracts spoken blood pressure readings (e.g., `"150 over 100"`, `"140/90"`) and requires explicit user confirmation before clinical logging when confidence is uncertain (`< 0.78`) in `en`, `ml`, `kn`, or `hi`.
3. **Adaptive VAD & Anti-Cutoff Timing (`src/utils/audioVadRecorder.ts`):**
   - `computeAudioFrameRms()` + `evaluateVadFrame()` track ambient background noise adaptively (`noiseFloorRms * 1.45` with floor clamp).
   - Configured `minRecordingMsBeforeAutoStop: 1100` ms and `silenceHangoverMs: 1500` ms so natural mid-sentence pauses in Malayalam, Kannada, and rural Indian speech are not cut off prematurely.
   - Wired real-time RMS audio bar visualizer (`[0..1]`) into `AssistantChatPanel.tsx` during voice capture.
4. **Gemini STT Hardening (`gemini_stt.py`):**
   - `maxOutputTokens: 1200`, `timeout_seconds: 45.0`, explicit anti-English-translation instructions, script-block verification, and rejection of silence/noise/executables (`test_agent_stage4_4_multilingual_voice.py`, `test_agent_stage4_4_live_voice.py`).

---

## 2. Language Matrix & Honest Tulu Status

| Language | Code | STT Status | TTS Status | Verified Confidence (Live Synthetic Clips) |
| --- | --- | --- | --- | --- |
| English (India) | `en` | Gemini `gemini-2.5-flash` (Verified) | Edge Neural `en-IN-NeerjaNeural` + Web Speech | Verified in E2E & Stage 4.4 |
| Malayalam | `ml` | Gemini `gemini-2.5-flash` (Verified) | Edge Neural `ml-IN-SobhanaNeural` | `0.95 – 1.0` across 4 live clips |
| Kannada | `kn` | Gemini `gemini-2.5-flash` (Verified) | Edge Neural `kn-IN-SapnaNeural` | `0.95 – 1.0` across 4 live clips |
| Hindi | `hi` | Gemini `gemini-2.5-flash` (Configured) | Edge Neural `hi-IN-SwaraNeural` | Deterministic routing + STT validated |
| Tulu | `tcy` | **Blocked (`stt_supported=False`)** | **Blocked (`tts_supported=False`)** | Never mislabeled as Kannada; safe text fallback |

- Verified automated tests: `test_03b_maternal_vocab_and_clinical_bp_confirmation`, `test_04_live_malayalam_and_kannada_tts_and_stt_roundtrip`, `test_agent_stage4_4_live_voice`, `scripts/run-stage20-voice-tests.mjs` (`08`), `scripts/run-stage35-voice-tests.mjs` (`5/5`).
- Real noisy rural clinic microphone recordings with live mothers and Tulu native speakers are outside automated CI and remain documented as field QA items.
