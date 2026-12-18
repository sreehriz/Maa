import { expect, test, type Page } from '@playwright/test';

const LIVE_ENABLED =
  (process.env.MOTHER_LLM_LIVE_TEST_ENABLED || '').trim().toLowerCase() === 'true';

async function loginAshaWorker(page: Page, workerId: string) {
  await page.goto('/login/asha');
  await page.fill('#asha-identifier-input', workerId);
  await page.fill('#asha-password-input', 'AshaPass@2026');
  await page.getByRole('button', { name: /sign in|login|continue/i }).click();
  await expect(page).toHaveURL(/\/asha\/dashboard/);
}

async function sendPromptAndWait(page: Page, text: string) {
  const input = page.locator('#assistant-composer-input');
  await input.fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden({
    timeout: 35_000,
  });
}

test.describe('ASHA Assigned Mothers, Basic Commands & Zero Speech-Interrupt Verification', () => {
  test('Deterministic UI: speech synthesis cancel never shows interrupted error banner & assigned patient cards render', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      // Simulate real Chromium SpeechSynthesisUtterance firing 'interrupted' on cancel(), capture spoken text & voice
      const spokenRecords: Array<{ text: string; voiceName: string; lang: string }> = [];
      (window as unknown as Record<string, unknown>).__spokenRecords = spokenRecords;
      let currentUtterance: {
        text?: string;
        lang?: string;
        voice?: { name?: string } | null;
        onerror?: ((ev: { error: string }) => void) | null;
        onend?: (() => void) | null;
      } | null = null;
      (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance = class {
        text: string;
        lang = 'en-US';
        rate = 1;
        pitch = 1;
        voice = null;
        onerror = null;
        onend = null;
        constructor(t: string) {
          this.text = t;
        }
      };
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          getVoices: () => [
            { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
            { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' },
          ],
          pause: () => {},
          resume: () => {},
          cancel: () => {
            if (currentUtterance && typeof currentUtterance.onerror === 'function') {
              currentUtterance.onerror({ error: 'interrupted' });
            }
            currentUtterance = null;
          },
          speak: (u: {
            text?: string;
            lang?: string;
            voice?: { name?: string } | null;
            onerror?: ((ev: { error: string }) => void) | null;
            onend?: (() => void) | null;
          }) => {
            spokenRecords.push({
              text: u.text || '',
              voiceName: u.voice?.name || '',
              lang: u.lang || '',
            });
            currentUtterance = u;
          },
        },
      });
    });

    await page.route('**/api/assistant/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ready',
          llm_provider: 'gemini',
          llm_model: 'gemini-2.5-flash',
          llm_configured: true,
          offline_llm_supported: false,
          stt_configured: true,
          tts_configured: false,
          auth_mode: 'dev_only_hmac',
          auth_is_production: false,
          persistence_adapter: 'in_memory',
        }),
      });
    });
    await page.route('**/api/ml/dev-auth/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock.token',
          refresh_token: 'mock_ref',
          expires_in_seconds: 3600,
        }),
      });
    });

    await page.route('**/api/assistant/sync', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ synced_count: 1, conflict_count: 0, failed_count: 0, outcomes: [] }),
      });
    });

    await page.route('**/api/assistant/voice/capabilities', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          backend_stt_configured: true,
          backend_tts_configured: false,
          offline_voice_supported: false,
          languages: [{ code: 'en', english_name: 'English', stt_supported: true, tts_supported: false }],
        }),
      });
    });
    await page.route('**/api/ml/dev-auth/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock.token',
          refresh_token: 'mock_ref',
          expires_in_seconds: 3600,
        }),
      });
    });
    await page.route('**/api/assistant/sync', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ synced_count: 1, conflict_count: 0, failed_count: 0, outcomes: [] }),
      });
    });
    await page.route('**/api/assistant/sync', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ synced_count: 1, conflict_count: 0, failed_count: 0, outcomes: [] }),
      });
    });
    await page.route('**/api/assistant/message/stream', async (route) => {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Deterministic test stream fallback' }),
      });
    });
    await page.route('**/api/assistant/message', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          conversation_id: 'conv-det-asha024',
          message_id: 'MSG-DET-1',
          portal_role: 'ASHA_WORKER',
          agent_type: 'asha_assistant',
          status: 'completed',
          reply_text: '### Assigned Cohort\n**Patient ID:** P231\n- **Gestational Age:** 38 weeks\n- **BP:** 120/80 mmHg',
          intent: 'patient_record_enquiry',
          scope: 'in_scope',
          language: {
            active_language: 'en',
            language_name: 'English',
            is_mixed_language: false,
            language_uncertain: false,
            text_supported: true,
            stt_supported: true,
            tts_supported: false,
          },
          actions: [
            {
              tool_name: 'search_assigned_mothers',
              action_class: 'READ',
              status: 'executed',
              summary: 'Completed search_assigned_mothers.',
              result: {
                count: 1,
                patients: [
                  {
                    patient_id: 'P231',
                    full_name: 'Asha Devi (Synthetic)',
                    village: 'Rampur Central',
                    gestational_week: 38,
                    trimester: 'Third Trimester',
                    care_status: 'flagged',
                    next_visit: '2026-12-25',
                  },
                ],
              },
            },
          ],
          safety_flags: {
            danger_sign_escalated: false,
            triggered_danger_signs: [],
            medical_boundary_enforced: false,
            input_safety_flagged: false,
            declares_patient_safe: false,
          },
          source_references: [],
        }),
      });
    });

    await loginAshaWorker(page, 'ASHA024');
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await sendPromptAndWait(page, 'Show my assigned mothers.');

    const log = page.getByRole('log');
    await expect(log).toContainText('search_assigned_mothers');
    await expect(log).toContainText('Asha Devi (Synthetic)');
    await expect(log).toContainText('P231');
    // Visual Markdown renders cleanly without literal ** or ###
    expect((await log.textContent()) || '').not.toContain('**Patient ID:**');
    expect((await log.textContent()) || '').not.toContain('### Assigned Cohort');

    // Voice auto-speaks in English (Microsoft Neerja Online), then supports Pause -> Resume -> Stop -> Replay cleanly
    await expect(page.getByText(/Speaking assistant response/)).toBeVisible();
    await expect(page.getByText(/Microsoft Neerja Online/)).toBeVisible();

    const spokenRecords = await page.evaluate(
      () => (window as unknown as { __spokenRecords: Array<{ text: string; voiceName: string; lang: string }> }).__spokenRecords
    );
    expect(spokenRecords.length).toBeGreaterThanOrEqual(1);
    expect(spokenRecords[0].voiceName).toBe('Microsoft Neerja Online (Natural) - English (India)');
    expect(spokenRecords[0].text).not.toContain('*');
    expect(spokenRecords[0].text).not.toContain('#');
    expect(spokenRecords[0].text).toContain('120 over 80 mmHg');

    await page.getByRole('button', { name: 'Pause' }).first().click();
    await expect(page.getByText(/Speech paused/)).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).first().click();
    await expect(page.getByText(/Speaking assistant response/)).toBeVisible();

    await page.getByRole('button', { name: 'Stop speaking' }).click();
    await expect(page.getByText('Browser speech synthesis was interrupted.')).toHaveCount(0);

    // Explicit Replay -> Stop audio cleanly
    await page.getByRole('button', { name: 'Replay audio' }).first().click();
    await page.getByRole('button', { name: 'Stop audio' }).click();
    await expect(page.getByText('Browser speech synthesis was interrupted.')).toHaveCount(0);
  });

  test('Live Gemini + FastAPI: ASHA024 & ASHA001 basic commands, Malayalam switch, and zero interrupts', async ({
    page,
  }) => {
    test.skip(!LIVE_ENABLED, 'Live basic-command E2E runs when MOTHER_LLM_LIVE_TEST_ENABLED=true.');
    test.setTimeout(180_000);

    const apiErrors: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/assistant/') && res.status() >= 400) {
        apiErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. ASHA024 (previously returned empty list!)
    await loginAshaWorker(page, 'ASHA024');
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await expect(page.getByText('Connected (gemini)')).toBeVisible({ timeout: 15_000 });

    await sendPromptAndWait(page, 'Show my assigned mothers.');
    const log24 = page.getByRole('log');
    await expect(log24).toContainText('search_assigned_mothers');
    await expect(log24).toContainText('Verified Read');
    await expect(log24).toContainText(/P23\d/);
    expect((await log24.textContent()) || '').not.toContain('no assigned mothers');

    // Auto-speech triggers automatically on ASHA024 reply; Stop speaking cleanly if active (zero interrupt banner)
    const stopBtn = page.getByRole('button', { name: /Stop speaking|Stop audio/i }).first();
    if (await stopBtn.isVisible().catch(() => false)) {
      await stopBtn.click();
    }
    await expect(page.getByText('Browser speech synthesis was interrupted.')).toHaveCount(0);

    await page.getByRole('button', { name: 'Logout' }).first().click();

    // 2. ASHA001 full basic commands + Malayalam language verification
    await loginAshaWorker(page, 'ASHA001');
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await expect(page.getByText('Connected (gemini)')).toBeVisible({ timeout: 15_000 });

    const log01 = page.getByRole('log');
    await sendPromptAndWait(page, 'Show my assigned mothers.');
    await expect(log01).toContainText('search_assigned_mothers');
    await expect(log01).toContainText('Janaki Devi (P001)');

    await sendPromptAndWait(page, 'Which mothers need follow-up?');
    await expect(log01).toContainText('identify_pending_followups');
    await expect(log01).toContainText(/P003|P004|P006/);

    await sendPromptAndWait(page, 'Summarize previous antenatal visits for P001.');
    await expect(log01).toContainText('summarize_antenatal_visits');
    await expect(log01).toContainText('2026-11-28');

    await sendPromptAndWait(page, 'What information is missing from P001 profile?');
    await expect(log01).toContainText('get_patient_profile');

    // Switching to Malayalam automatically streams & speaks Malayalam via ml-IN-SobhanaNeural; test explicit Replay too
    await page.getByLabel('Conversation language').selectOption('ml');
    const synthPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/assistant/voice/synthesize') &&
        (res.request().postData() || '').includes('"ml"'),
      { timeout: 30_000 }
    );
    await sendPromptAndWait(page, 'Show my assigned mothers.');
    await expect(log01).toContainText('Malayalam');
    const finalText = (await log01.textContent()) || '';
    expect(/[\u0D00-\u0D7F]/.test(finalText)).toBe(true);

    const synthRes = await synthPromise;
    expect(synthRes.status()).toBe(200);
    const synthJson = (await synthRes.json()) as {
      status?: string;
      voice_id?: string;
      mime_type?: string;
    };
    expect(synthJson.status).toBe('synthesized');
    expect(synthJson.voice_id).toBe('ml-IN-SobhanaNeural');
    expect(synthJson.mime_type).toBe('audio/mpeg');
    await expect(page.getByText(/No native Malayalam female voice/)).toHaveCount(0);
    await expect(page.getByText('Browser speech synthesis was interrupted.')).toHaveCount(0);
    expect(apiErrors).toEqual([]);
  });

  test('Deterministic Sub-stage F/G: Mother interactive Slot Picker -> Confirm Booking, Auto-detect language, ASHA Daily Task Card & Mobile Layout', async ({
    page,
  }) => {
    // Retrieve seeded phone number for P001 from IndexedDB
    await loginAshaWorker(page, 'ASHA001');
    const p001Phone = await page.evaluate(async () => {
      return await new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('MotherHealthcareDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('mothers', 'readonly');
          const allReq = tx.objectStore('mothers').getAll();
          allReq.onsuccess = () => {
            const rows = (allReq.result || []) as Array<{
              motherId?: string;
              mobileNumber?: string;
            }>;
            const found = rows.find((r) => r.motherId === 'P001') ?? rows[0];
            db.close();
            resolve(found?.mobileNumber ?? '');
          };
          allReq.onerror = () => reject(allReq.error);
        };
      });
    });
    expect(p001Phone.length).toBeGreaterThanOrEqual(10);
    await page.getByRole('button', { name: 'Logout' }).first().click();

    await page.route('**/api/assistant/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ready',
          llm_provider: 'gemini',
          llm_model: 'gemini-2.5-flash',
          llm_configured: true,
          offline_llm_supported: false,
          stt_configured: true,
          tts_configured: false,
          auth_mode: 'dev_only_hmac',
          auth_is_production: false,
          persistence_adapter: 'sqlite',
        }),
      });
    });
    await page.route('**/api/ml/dev-auth/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock.token',
          refresh_token: 'mock_ref',
          expires_in_seconds: 3600,
        }),
      });
    });

    await page.route('**/api/assistant/sync', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ synced_count: 1, conflict_count: 0, failed_count: 0, outcomes: [] }),
      });
    });

    await page.route('**/api/assistant/voice/capabilities', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          backend_stt_configured: true,
          backend_tts_configured: false,
          offline_voice_supported: false,
          languages: [{ code: 'en', english_name: 'English', stt_supported: true, tts_supported: false }],
        }),
      });
    });
    await page.route('**/api/ml/dev-auth/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock.token',
          refresh_token: 'mock_ref',
          expires_in_seconds: 3600,
        }),
      });
    });
    await page.route('**/api/assistant/sync', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ synced_count: 1, conflict_count: 0, failed_count: 0, outcomes: [] }),
      });
    });
    await page.route('**/api/assistant/message/stream', async (route) => {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Deterministic test stream fallback' }),
      });
    });

    await page.route('**/api/assistant/message', async (route) => {
      const postData = route.request().postDataJSON() as {
        message?: string;
        portal_role?: string;
        confirmation_token?: string | null;
      };
      const text = (postData?.message || '').toLowerCase();

      if (postData?.confirmation_token === 'tok-book-f1') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation_id: 'conv-mother-fg',
            message_id: 'MSG-BOOK-CONFIRMED',
            portal_role: 'MOTHER',
            agent_type: 'mother_agent',
            status: 'completed',
            reply_text: 'Your antenatal checkup is confirmed for **2026-12-28** at 10:00 AM.',
            intent: 'appointment_enquiry',
            scope: 'in_scope',
            language: {
              active_language: 'en',
              language_name: 'English',
              is_mixed_language: false,
              language_uncertain: false,
              text_supported: true,
              stt_supported: true,
              tts_supported: false,
            },
            actions: [
              {
                tool_name: 'schedule_appointment',
                action_class: 'LOW_RISK_WRITE',
                status: 'executed',
                lifecycle_state: 'completed',
                summary: 'Appointment booked cleanly.',
                result: {
                  appointment_code: 'APT-F1',
                  patient_id: 'P001',
                  date: '2026-12-28',
                  appointment_time: '10:00 AM',
                  location: 'PHC Rampur',
                  status: 'scheduled',
                },
              },
            ],
            safety_flags: {
              danger_sign_escalated: false,
              triggered_danger_signs: [],
              medical_boundary_enforced: false,
              input_safety_flagged: false,
              declares_patient_safe: false,
            },
            source_references: [],
          }),
        });
        return;
      }

      if (text.includes('schedule appointment on')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation_id: 'conv-mother-fg',
            message_id: 'MSG-BOOK-AWAIT',
            portal_role: 'MOTHER',
            agent_type: 'mother_agent',
            status: 'awaiting_confirmation',
            confirmation_required: true,
            confirmation_token: 'tok-book-f1',
            confirmation_prompt: 'Confirm booking antenatal slot on 2026-12-28 at 10:00 AM (PHC Rampur)?',
            reply_text: 'Please confirm booking your checkup on 2026-12-28 at 10:00 AM.',
            intent: 'appointment_enquiry',
            scope: 'in_scope',
            language: {
              active_language: 'en',
              language_name: 'English',
              is_mixed_language: false,
              language_uncertain: false,
              text_supported: true,
              stt_supported: true,
              tts_supported: false,
            },
            actions: [
              {
                tool_name: 'schedule_appointment',
                action_class: 'LOW_RISK_WRITE',
                status: 'awaiting_confirmation',
                lifecycle_state: 'awaiting_confirmation',
                summary: 'Awaiting explicit confirmation to book clinic slot.',
                result: null,
              },
            ],
            safety_flags: {
              danger_sign_escalated: false,
              triggered_danger_signs: [],
              medical_boundary_enforced: false,
              input_safety_flagged: false,
              declares_patient_safe: false,
            },
            source_references: [],
          }),
        });
        return;
      }

      if (text.includes('daily task summary')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation_id: 'conv-asha-fg',
            message_id: 'MSG-ASHA-DAILY',
            portal_role: 'ASHA_WORKER',
            agent_type: 'asha_agent',
            status: 'completed',
            reply_text: 'Here is your prioritized operational task summary for today.',
            intent: 'patient_record_enquiry',
            scope: 'in_scope',
            language: {
              active_language: 'en',
              language_name: 'English',
              is_mixed_language: false,
              language_uncertain: false,
              text_supported: true,
              stt_supported: true,
              tts_supported: false,
            },
            actions: [
              {
                tool_name: 'generate_daily_task_summary',
                action_class: 'READ',
                status: 'executed',
                lifecycle_state: 'completed',
                summary: 'Assembled daily cohort follow-up summary.',
                result: {
                  overdue_count: 1,
                  upcoming_week_count: 2,
                  priority_followup_count: 3,
                  pending_reminder_count: 4,
                  priority_followups: [
                    {
                      patient_id: 'P001',
                      full_name: 'Janaki Devi (Synthetic)',
                      next_visit: '2026-12-26',
                      care_status: 'follow-up',
                    },
                  ],
                },
              },
            ],
            safety_flags: {
              danger_sign_escalated: false,
              triggered_danger_signs: [],
              medical_boundary_enforced: false,
              input_safety_flagged: false,
              declares_patient_safe: false,
            },
            source_references: [],
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          conversation_id: 'conv-mother-fg',
          message_id: 'MSG-SLOTS-1',
          portal_role: 'MOTHER',
          agent_type: 'mother_agent',
          status: 'completed',
          reply_text: 'Here are verified clinic slots available next week.',
          intent: 'appointment_enquiry',
          scope: 'in_scope',
          language: {
            active_language: 'en',
            language_name: 'English',
            is_mixed_language: false,
            language_uncertain: false,
            text_supported: true,
            stt_supported: true,
            tts_supported: false,
          },
          actions: [
            {
              tool_name: 'check_appointment_availability',
              action_class: 'READ',
              status: 'executed',
              lifecycle_state: 'completed',
              summary: 'Found 2 verified clinic slots.',
              result: {
                available_slots: [
                  { slot_id: 'S1', date: '2026-12-28', appointment_time: '10:00 AM', location: 'PHC Rampur' },
                  { slot_id: 'S2', date: '2026-12-29', appointment_time: '11:30 AM', location: 'Sub-Centre A' },
                ],
              },
            },
          ],
          safety_flags: {
            danger_sign_escalated: false,
            triggered_danger_signs: [],
            medical_boundary_enforced: false,
            input_safety_flagged: false,
            declares_patient_safe: false,
          },
          source_references: [],
        }),
      });
    });

    // Mother Portal login & Assistant flow
    await page.goto('/login/mother');
    await page.fill('#mother-mobile-input', p001Phone.slice(-10));
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await page.getByRole('button', { name: 'Auto-fill' }).click();
    await page.getByRole('button', { name: /Verify/i }).click();
    await expect(page).toHaveURL(/\/mother\/dashboard/);

    await page.getByRole('button', { name: 'AI Assistant' }).first().click();
    await expect(page.locator('#mother-assistant-heading')).toContainText('MOTHER Pregnancy Assistant');

    // Auto-detect language option exists and is selectable
    const langSelect = page.getByLabel('Conversation language');
    await langSelect.selectOption('auto');
    await expect(langSelect).toHaveValue('auto');

    // Open Voice Settings drawer and verify Malayalam / Kannada / Default female options & controls
    await page.getByRole('button', { name: 'Voice settings' }).click();
    const settingsRegion = page.getByRole('region', { name: 'Voice settings' });
    await expect(settingsRegion).toContainText('Voice & Regional Speech Preferences');
    await settingsRegion.getByLabel('Malayalam voice').selectOption('Kore');
    await settingsRegion.getByLabel('Kannada voice').selectOption('Aoede');
    await expect(settingsRegion.getByLabel('Enable voice playback')).toBeChecked();
    await expect(settingsRegion.getByLabel('Automatic language detection')).toBeChecked();
    await settingsRegion.getByRole('button', { name: 'Close voice settings' }).click();

    // Suggested starting topic chip -> slot picker -> select -> confirm booking -> confirmed card -> contextual quick-reply chip
    await page.getByRole('button', { name: 'Next appointment' }).click();
    const motherLog = page.getByRole('log');
    await expect(motherLog).toContainText('Select a verified clinic slot to book:');
    await expect(motherLog).toContainText('2026-12-28');

    await motherLog.getByRole('button', { name: 'Select' }).first().click();
    await expect(motherLog).toContainText('Explicit confirmation required before proceeding:');
    await motherLog.getByRole('button', { name: 'Confirm & Proceed' }).click();
    await expect(motherLog).toContainText('Completed & Saved');
    await expect(motherLog).toContainText('APT-F1');
    await expect(page.getByRole('button', { name: 'Remind me day before' })).toBeVisible();

    // Switch to ASHA Portal -> Daily Task 4-metric card + contextual chip + mobile overflow check
    await page.getByRole('button', { name: 'Logout' }).first().click();
    await loginAshaWorker(page, 'ASHA001');
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await sendPromptAndWait(page, 'Generate daily task summary.');
    const ashaLog = page.getByRole('log');
    await expect(ashaLog).toContainText('Overdue');
    await expect(ashaLog).toContainText('Priority Follow-ups');
    await expect(ashaLog).toContainText('Priority Action Queue:');
    await expect(page.getByRole('button', { name: 'Daily task summary' })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 4
    );
    expect(hasHorizontalOverflow).toBe(false);
  });

  test('Deterministic Stage 8 UI: ASHA ML Cohort Screening Card -> Inspect ML Risk Card renders cleanly', async ({
    page,
  }) => {
    await page.route('**/api/assistant/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ready',
          llm_provider: 'gemini',
          llm_model: 'gemini-2.5-flash',
          llm_configured: true,
          offline_llm_supported: false,
          stt_configured: true,
          tts_configured: false,
          auth_mode: 'dev_only_hmac',
          auth_is_production: false,
          persistence_adapter: 'in_memory',
        }),
      });
    });

    await page.route('**/api/ml/dev-auth/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'mock.token',
          refresh_token: 'mock_ref',
          expires_in_seconds: 3600,
        }),
      });
    });

    await page.route('**/api/assistant/sync', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ synced_count: 1, conflict_count: 0, failed_count: 0, outcomes: [] }),
      });
    });

    await page.route('**/api/assistant/voice/capabilities', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          backend_stt_configured: true,
          backend_tts_configured: false,
          offline_voice_supported: false,
          languages: [{ code: 'en', english_name: 'English', stt_supported: true, tts_supported: false }],
        }),
      });
    });

    await page.route('**/api/assistant/message/stream', async (route) => {
      const body = route.request().postDataJSON() as { message?: string };
      const msg = (body?.message || '').toLowerCase();
      const isPatientInspect = msg.includes('p002') || msg.includes('inspect ml risk');
      const payload = isPatientInspect
        ? {
            conversation_id: 'conv-ml-card',
            message_id: 'MSG-ML-2',
            portal_role: 'ASHA_WORKER',
            agent_type: 'asha_assistant',
            status: 'completed',
            reply_text:
              'P002 (Meena Kumari) shows elevated BP (142/92 mmHg), experimental Model 2 High Risk, and recorded clinical warnings.',
            intent: 'patient_record_enquiry',
            scope: 'in_scope',
            language: {
              active_language: 'en',
              language_name: 'English',
              detected_input_language: 'en',
              is_mixed_language: false,
              mixed_languages: [],
              language_uncertain: false,
              text_supported: true,
              stt_supported: true,
              tts_supported: true,
            },
            actions: [
              {
                tool_name: 'get_patient_ml_risk',
                action_class: 'READ',
                status: 'executed',
                lifecycle_state: 'completed',
                summary: 'Evaluated experimental Model 1 & Model 2 risk for P002.',
                result: {
                  patient_id: 'P002',
                  patient_name: 'Meena Kumari (Synthetic)',
                  gestational_week: 32,
                  trimester: 'Third Trimester',
                  care_status: 'flagged',
                  next_visit: '2026-12-19',
                  recorded_measurements: {
                    systolic_bp_mmhg: 142,
                    diastolic_bp_mmhg: 92,
                    blood_sugar_mmol: 8.1,
                    heart_rate_bpm: 96,
                    haemoglobin_g_dl: 9.8,
                  },
                  measurements_are_outdated: false,
                  recorded_clinical_warnings: ['elevated_blood_pressure_history'],
                  missing_fields: [],
                  model_1_prediction: {
                    status: 'experimental_prediction',
                    predicted_label: 'Low Risk',
                    model_version: '1.0',
                  },
                  model_2_prediction: {
                    status: 'experimental_prediction',
                    predicted_label: 'high risk',
                    model_version: '1.0',
                  },
                  top_contributing_recorded_factors: [
                    'Recorded elevated blood pressure (142/92 mmHg) — verify repeat BP.',
                  ],
                  recommended_asha_next_steps: [
                    'Arrange timely ANM/Medical Officer review.',
                  ],
                  prediction_timestamp_utc: '2026-12-18T05:00:00Z',
                  experimental_disclaimer:
                    'Experimental ML screening output (not clinically validated and not a medical diagnosis).',
                },
              },
            ],
            safety_flags: {
              danger_sign_escalated: false,
              triggered_danger_signs: [],
              medical_boundary_enforced: false,
              input_safety_flagged: false,
              declares_patient_safe: false,
            },
            source_references: [],
          }
        : {
            conversation_id: 'conv-ml-card',
            message_id: 'MSG-ML-1',
            portal_role: 'ASHA_WORKER',
            agent_type: 'asha_assistant',
            status: 'completed',
            reply_text: 'Evaluated 10 assigned mothers: 1 ML High Risk, 2 Clinical Warnings.',
            intent: 'patient_record_enquiry',
            scope: 'in_scope',
            language: {
              active_language: 'en',
              language_name: 'English',
              detected_input_language: 'en',
              is_mixed_language: false,
              mixed_languages: [],
              language_uncertain: false,
              text_supported: true,
              stt_supported: true,
              tts_supported: true,
            },
            actions: [
              {
                tool_name: 'get_cohort_risk_status',
                action_class: 'READ',
                status: 'executed',
                lifecycle_state: 'completed',
                summary: 'Screened assigned mothers cohort.',
                result: {
                  total_assigned_evaluated: 10,
                  ml_high_risk_count: 1,
                  clinical_warning_count: 2,
                  incomplete_data_count: 1,
                  outdated_data_count: 1,
                  ordered_patient_ids: ['P002', 'P003'],
                  patients: [
                    {
                      patient_id: 'P002',
                      patient_name: 'Meena Kumari (Synthetic)',
                      gestational_week: 32,
                      care_status: 'flagged',
                      next_visit: '2026-12-19',
                      model_2_label: 'high risk',
                      recorded_clinical_warnings: ['elevated_blood_pressure_history'],
                      measurements_are_outdated: false,
                      missing_fields: [],
                    },
                    {
                      patient_id: 'P003',
                      patient_name: 'Lakshmi Devi (Synthetic)',
                      gestational_week: 26,
                      care_status: 'routine',
                      next_visit: '2026-12-22',
                      model_2_label: null,
                      recorded_clinical_warnings: [],
                      measurements_are_outdated: false,
                      missing_fields: ['SystolicBP', 'DiastolicBP'],
                    },
                  ],
                  experimental_disclaimer:
                    'Experimental ML screening output (not clinically validated and not a medical diagnosis).',
                },
              },
            ],
            safety_flags: {
              danger_sign_escalated: false,
              triggered_danger_signs: [],
              medical_boundary_enforced: false,
              input_safety_flagged: false,
              declares_patient_safe: false,
            },
            source_references: [],
          };

      const sse =
        `data: ${JSON.stringify({ event: 'status', phase: 'thinking' })}\n\n` +
        `data: ${JSON.stringify({ event: 'text_delta', delta: payload.reply_text })}\n\n` +
        `data: ${JSON.stringify({ event: 'final', response: payload })}\n\n`;
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse,
      });
    });

    await loginAshaWorker(page, 'ASHA001');
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await expect(page.getByText('Connected (gemini)')).toBeVisible({ timeout: 15_000 });
    await sendPromptAndWait(page, 'Are any mothers at risk today?');

    const log = page.getByRole('log');
    await expect(log).toContainText('Assigned Checked');
    await expect(log).toContainText('ML High Risk');
    await expect(log).toContainText('Meena Kumari (Synthetic)');
    await expect(log).toContainText('Missing: SystolicBP, DiastolicBP');

    // Click interactive Inspect ML Risk button on P002 card
    await log.getByRole('button', { name: 'Inspect ML Risk' }).first().click();
    await expect(log).toContainText('Model 1 · Obstetric Risk');
    await expect(log).toContainText('Model 2 · Maternal Vitals');
    await expect(log).toContainText('142/92 mmHg');
    await expect(log).toContainText('Experimental ML screening output');
  });
});
