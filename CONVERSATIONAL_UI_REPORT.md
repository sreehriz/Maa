# MOTHER — Conversational UI & Rich Interactive Cards Report

**Date:** 2026-12-18

---

## 1. Visual Theme & Progressive UX Preserved

All upgrades preserve MOTHER's blush-pink (`#FFDDDD`), warm cream (`#FFF4DE`), peach (`#FFE8C4`), accent pink (`#FFCED8`), and `Libre Baskerville` / accessible sans typography with full dark-mode support:
- **Animated Thinking State (`AssistantChatPanel.tsx`):** Shows an immediate user message bubble alongside an animated three-dot `"Assistant is typing"` status indicator (`role="status"`) before progressive token deltas stream in via `SafeMarkdownText`.
- **Unified Automatic Speech & Controls:** Every relevant assistant response speaks automatically at a comfortable pace with `Pause` / `Resume` / `Stop speaking`, inline `Replay` per message (`AssistantMessageCard.tsx`), Voice Settings drawer (Malayalam, Kannada, Default female voices, auto-detect, rate), and adaptive RMS VAD waveform bars (`src/utils/audioVadRecorder.ts`).

---

## 2. Rich Structured Tool Cards (`src/components/assistant/AssistantInteractiveCards.tsx`)

Added & verified progressive glassmorphism cards inside chat messages:
1. **Cohort ML & Warning Screening Card (`get_cohort_risk_status`):**
   - Top 4 summary counters: `Assigned Checked`, `ML High Risk`, `Clinical Warnings`, `Missing / Stale`.
   - Ordered mother summary cards showing gestational week, next visit, separate `ML:` pill and care-status badge, distinct warning / outdated (`>30d`) / missing-field tags, and 1-click **`Inspect ML Risk`** & **`Follow-up Plan`** action buttons.
2. **Individual Experimental ML Profile Card (`get_patient_ml_risk`):**
   - Displays `Model 1 · Obstetric Risk` and `Model 2 · Maternal Vitals` side-by-side status pills + version, recorded BP/Glucose/HR/Hb (explicitly labeling unrecorded items `Missing`), clinical warning badges, `Observed Factors`, `Recommended ASHA Actions`, evaluation timestamp, non-diagnostic disclaimer, and 1-click `ANC History` / `Follow-up Checklist` triggers.
3. **Existing Portal Cards & Quick Replies:**
   - Interactive Clinic Slot Picker (`Select`), Appointment Reschedule/Cancel cards, Daily 4-Metric Task Summary, Reminders (`Mark Done`), and contextual quick-reply chips (`buildContextualQuickReplies`, including `Mothers at risk today` & `Inspect second patient`).
4. **Chromium E2E Verified (`task-4824`):** All 4 Playwright tests passed (`4/4` in `1.2m`), including mobile `390x844` overflow check (`scrollWidth <= innerWidth + 4`).
