# MOTHER — Tulu (`tcy`) Language Quality Assurance Report (Stage 4.4 Phase 5)

**Overall Status:** Text routing implemented; **Tulu Voice (STT & TTS) is BLOCKED / UNAVAILABLE; Native Human QA is PENDING.**  
**Policy Rule:** Translated Kannada (`kn`) or Malayalam (`ml`) results are **NEVER** treated as proof of Tulu quality.

---

## 1. Per-Capability Evaluation Matrix for Tulu (`tcy`)

| Capability | Technical State | Verification Basis | Human Native QA | Production Status |
| :--- | :--- | :--- | :--- | :--- |
| Script & Lexical Routing (`LanguageRouter`) | Recognizes Kannada-script & Romanised Tulu lexical cues (`yank`, `bodu`, `ijji`, `elya`, `panle`) | Unit tested (`test_agent_stage3_4_multilingual`, `test_agent_stage4_4_multilingual_voice`) | **Pending** | Not production-verified |
| Live LLM Text Response (`gemini-2.5-flash`) | Routing probe (`s41_live_lang_tcy`) executed with HTTP 200 in Stage 4.1 | Automated live API completion probe only | **Pending native Tulu speaker fluency/medical QA** | Experimental / Unverified |
| Speech-to-Text (STT) | **Explicitly blocked (`stt_supported: false`)** across `GeminiMultimodalSTTProvider`, `OpenAICompatibleSTTProvider`, `NullUnconfiguredSTTProvider`, and frontend `resolveSpeechLocale('tcy') === null` | Verified live (`test_agent_stage4_4_live_voice` confirmed Tulu request returns `status="unavailable"`) and unit tested | Not applicable until Tulu ASR evaluated | **Blocked / Unavailable** |
| Text-to-Speech (TTS) | **Explicitly blocked (`tts_supported: false`)** on backend & Web Speech API; renders safe text fallback message | Unit tested (`assistantStage35Voice.test.ts` + backend tests) | Not applicable until Tulu voice model evaluated | **Blocked / Unavailable** |

---

## 2. Outstanding Native-Speaker Evaluation Criteria (Required Before Enabling Voice)

1. **Native Speech Recognition & Transcription Accuracy:** Phonetic/WER accuracy test across coastal Karnataka dialects (Common/Brahmin/Shivalli/Southern Tulu) on maternal terms and numeric vitals (`BP 120/80`, week counts).
2. **Medical Terminology & Cultural Appropriateness:** Native obstetric health educator validation confirming Tulu antenatal, nutrition, and red-flag danger phrases do not shift clinical meaning or confuse patients with Kannada/Malayalam loanwords.
3. **Code-Switching Fidelity:** Mixed Tulu–Kannada–English conversational speech evaluation with bilingual ASHA workers.
4. **Voice Synthesis Intelligibility:** Native speaker MOS intelligibility and naturalness scoring before removing the `MOTHER_STT_TULU_VERIFIED` / `MOTHER_TTS_TULU_VERIFIED` safety gates.

---

## 3. Safe Interim User Experience

When a user selects `ತುಳು (Tulu text)` in `AssistantChatPanel`, MOTHER permits text chat (with explicit unverified-fluency awareness) and disables/blocks Tulu mic recording and voice synthesis cleanly with a direct instruction to type in Tulu/Kannada script or switch voice language to English, Kannada, Malayalam, or Hindi.
