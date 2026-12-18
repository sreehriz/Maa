import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'e2e', 'screenshots', 'stage4_8');

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

async function openAshaAssistant(page: Page) {
  await page.goto('/login/asha');
  await page.fill('#asha-identifier-input', 'ASHA001');
  await page.fill('#asha-password-input', 'AshaPass@2026');
  await page.getByRole('button', { name: /sign in|login|continue/i }).click();
  await expect(page).toHaveURL(/\/asha\/dashboard/);
  await page.getByRole('button', { name: 'AI Assistant' }).click();
  await expect(page.locator('#mother-assistant-heading')).toContainText(
    'ASHA Workflow Assistant'
  );
}

test.describe('MOTHER Stage 4.8 — Deterministic Failure, Recovery & UI State Matrix', () => {
  test('Phase 4.1–4.4 & 4.6–4.9: 429 rate limit, provider_unavailable, invalid JSON, duplicate guard, session expiration, offline/online recovery & action states', async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    ensureScreenshotDir();
    await openAshaAssistant(page);

    const log = page.getByRole('log');
    const composer = page.locator('#assistant-composer-input');
    const sendBtn = page.getByRole('button', { name: 'Send message' });

    let mode:
      | 'rate_limit_429'
      | 'provider_unavailable'
      | 'invalid_json'
      | 'slow_duplicate'
      | 'session_expired_401'
      | 'action_matrix'
      | 'passthrough' = 'rate_limit_429';

    let inFlightCalls = 0;

    await page.route('**/api/assistant/message/stream', async (route) => {
      if (mode === 'passthrough') {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Deterministic test stream fallback' }),
      });
    });

    await page.route('**/api/assistant/message', async (route) => {
      inFlightCalls += 1;

      if (mode === 'rate_limit_429') {
        await route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Rate limit exceeded' }),
        });
        return;
      }

      if (mode === 'provider_unavailable') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation_id: 'conv-s48-unavail',
            message_id: 'MSG-UNAVAIL-1',
            portal_role: 'ASHA_PORTAL',
            agent_type: 'asha_agent',
            status: 'provider_unavailable',
            reply_text:
              'The conversational AI service is temporarily busy. Please wait a moment and try again.',
            language: {
              active_language: 'en',
              language_name: 'English',
              detected_input_language: 'en',
              is_mixed_language: false,
              mixed_languages: [],
              language_uncertain: false,
              text_supported: true,
              stt_supported: false,
              tts_supported: false,
            },
            actions: [],
            confirmation_required: false,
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

      if (mode === 'invalid_json') {
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<html><body>Malformed gateway HTML</body></html>',
        });
        return;
      }

      if (mode === 'slow_duplicate') {
        await page.waitForTimeout(700);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation_id: 'conv-s48-dup',
            message_id: 'MSG-DUP-1',
            portal_role: 'ASHA_PORTAL',
            agent_type: 'asha_agent',
            status: 'completed',
            reply_text: 'Loaded assigned mothers summary safely.',
            language: {
              active_language: 'en',
              language_name: 'English',
              detected_input_language: 'en',
              is_mixed_language: false,
              mixed_languages: [],
              language_uncertain: false,
              text_supported: true,
              stt_supported: false,
              tts_supported: false,
            },
            actions: [
              {
                tool_name: 'get_assigned_patients',
                action_class: 'READ',
                status: 'executed',
                summary: 'Retrieved 2 assigned synthetic profiles cleanly.',
              },
            ],
            confirmation_required: false,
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

      if (mode === 'session_expired_401') {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Session expired or revoked' }),
        });
        return;
      }

      if (mode === 'action_matrix') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation_id: 'conv-s48-actions',
            message_id: 'MSG-ACT-MATRIX',
            portal_role: 'ASHA_PORTAL',
            agent_type: 'asha_agent',
            status: 'awaiting_confirmation',
            reply_text: 'Review the pending BP recording and previous failed check before confirming.',
            language: {
              active_language: 'en',
              language_name: 'English',
              detected_input_language: 'en',
              is_mixed_language: false,
              mixed_languages: [],
              language_uncertain: false,
              text_supported: true,
              stt_supported: false,
              tts_supported: false,
            },
            actions: [
              {
                tool_name: 'get_patient_profile',
                action_class: 'READ',
                status: 'executed',
                summary: 'Verified P001 patient identity.',
              },
              {
                tool_name: 'record_antenatal_visit',
                action_class: 'SENSITIVE_WRITE',
                status: 'awaiting_confirmation',
                summary: 'Save BP 122/78 for P001.',
              },
              {
                tool_name: 'create_reminder',
                action_class: 'LOW_RISK_WRITE',
                status: 'validation_failed',
                summary: 'Reminder date cannot be in the past.',
              },
            ],
            confirmation_required: true,
            confirmation_token: 'tok-s48-confirm-1',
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

      await route.continue();
    });

    // 1) HTTP 429 rate limiting: never fabricates success, preserves draft, surfaces Retry button
    await composer.fill('Check assigned followups');
    await sendBtn.click();
    await expect(log).toContainText('Request Failed · No Changes Applied');
    await expect(log).toContainText('Rate limit reached (HTTP 429)');
    await expect(log.getByRole('button', { name: 'Retry sending' }).first()).toBeVisible();
    await expect(composer).toHaveValue('Check assigned followups');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '07_ui_rate_limit_429.png'),
      fullPage: true,
    });

    // 2) Backend provider_unavailable payload -> distinguishes Service Temporarily Unavailable
    mode = 'provider_unavailable';
    await log.getByRole('button', { name: 'Retry sending' }).first().click();
    await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden();
    await expect(log).toContainText('AI Service Temporarily Unavailable');
    await expect(log).not.toContainText('AI Response Generated');

    // 3) Invalid / malformed HTML body with HTTP 200 -> sanitized error, no crash
    mode = 'invalid_json';
    await composer.fill('Check corrupted payload recovery');
    await sendBtn.click();
    await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden();
    await expect(log).toContainText('Received an invalid response format');
    await expect(log).toContainText('Request Failed · No Changes Applied');

    // 4) Duplicate message submission prevention & loading indicator
    inFlightCalls = 0;
    mode = 'slow_duplicate';
    await composer.fill('List assigned patients cleanly');
    await sendBtn.click();
    await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeVisible();
    await expect(sendBtn).toBeDisabled();
    // Pressing Enter while sending must not submit a duplicate request
    await composer.press('Enter');
    await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden();
    await expect(log).toContainText('Loaded assigned mothers summary safely.');
    expect(inFlightCalls).toBe(1);

    // 5) Session expiration (HTTP 401) -> token cleared & honest auth failure, then recovery
    mode = 'session_expired_401';
    await composer.fill('Check session expiry recovery');
    await sendBtn.click();
    await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden();
    await expect(log).toContainText('session authorization expired');
    mode = 'slow_duplicate';
    await log.getByRole('button', { name: 'Retry sending' }).last().click();
    await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden();
    expect(await log.locator('article').count()).toBeGreaterThanOrEqual(12);

    // 6) Action distinction matrix (Executed vs Awaiting Confirmation vs Action Failed)
    mode = 'action_matrix';
    await composer.fill('Record BP 122/78 for P001');
    await sendBtn.click();
    await expect(log).toContainText('Verified Read');
    await expect(log).toContainText('Awaiting Confirmation');
    await expect(log).toContainText('Action Failed');
    await expect(log.getByRole('button', { name: 'Confirm & Proceed' })).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '09_ui_action_states.png'),
      fullPage: true,
    });
    await log.getByRole('button', { name: 'Cancel' }).click();
    await expect(log).toContainText('Cancelled by user.');

    // 7) Offline disconnection & reconnection recovery (real offline event + online reconnect)
    await context.setOffline(true);
    await expect(page.getByText('Offline mode active:')).toBeVisible();
    await composer.fill('When is P001 due?');
    await sendBtn.click();
    await expect(log).toContainText('Offline · Service Unavailable');
    await expect(composer).toHaveValue('When is P001 due?');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '08_ui_offline_preserved.png'),
      fullPage: true,
    });

    await context.setOffline(false);
    mode = 'slow_duplicate';
    await page.getByText('Offline mode active:').waitFor({ state: 'hidden', timeout: 10_000 });
    await log.getByRole('button', { name: 'Retry sending' }).last().click();
    await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden();
    await expect(log).toContainText('Loaded assigned mothers summary safely.');
  });

  test('Phase 4.5: Real AbortController 20s timeout handling and retry recovery', async ({
    page,
  }) => {
    test.setTimeout(50_000);
    await openAshaAssistant(page);

    let timedOutOnce = false;
    await page.route('**/api/assistant/message/stream', async (route) => {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Deterministic timeout stream fallback' }),
      });
    });
    await page.route('**/api/assistant/message', async (route) => {
      if (!timedOutOnce) {
        timedOutOnce = true;
        // Exceed MotherAssistantApiClient DEFAULT_TIMEOUT_MS (20000ms) cleanly
        await page.waitForTimeout(22_000).catch(() => undefined);
        await route.abort('timedout').catch(() => undefined);
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          conversation_id: 'conv-s48-timeout-rec',
          message_id: 'MSG-TIMEOUT-REC',
          portal_role: 'ASHA_PORTAL',
          agent_type: 'asha_agent',
          status: 'completed',
          reply_text: 'Recovered cleanly after timeout.',
          language: {
            active_language: 'en',
            language_name: 'English',
            detected_input_language: 'en',
            is_mixed_language: false,
            mixed_languages: [],
            language_uncertain: false,
            text_supported: true,
            stt_supported: false,
            tts_supported: false,
          },
          actions: [],
          confirmation_required: false,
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

    const composer = page.locator('#assistant-composer-input');
    const log = page.getByRole('log');
    await composer.fill('Test backend timeout');
    await page.getByRole('button', { name: 'Send message' }).click();

    await expect(log).toContainText('took too long to respond', { timeout: 28_000 });
    await expect(log).toContainText('Request Failed · No Changes Applied');
    await expect(composer).toHaveValue('Test backend timeout');

    await log.getByRole('button', { name: 'Retry sending' }).first().click();
    await expect(log).toContainText('Recovered cleanly after timeout.');
  });
});
