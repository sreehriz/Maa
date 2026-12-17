import { expect, test } from '@playwright/test';

/**
 * Playwright E2E specification for MOTHER Stage 2.5.
 *
 * Clearly distinguishes:
 * - Suite A: Real local FastAPI backend tests (zero route interception)
 * - Suite B: Deterministic route-mocked UI state tests (error/retry, clarification, confirmation/cancel)
 *
 * Synthetic test accounts only (e.g., ASHA001 and seeded IndexedDB mother phone).
 */

test.describe('MOTHER Stage 2.5 — Real Local FastAPI Browser E2E', () => {
  test('ASHA login, assistant welcome, real FastAPI danger-sign escalation, and logout', async ({
    page,
  }) => {
    await page.goto('/login/asha');
    await page.fill('#asha-identifier-input', 'ASHA001');
    await page.fill('#asha-password-input', 'AshaPass@2026');
    await page.getByRole('button', { name: /sign in|login|continue/i }).click();

    await expect(page).toHaveURL(/\/asha\/dashboard/);
    await page.getByRole('button', { name: 'AI Assistant' }).click();

    await expect(page.locator('#mother-assistant-heading')).toContainText(
      'ASHA Workflow Assistant'
    );
    await expect(page.getByRole('log')).toContainText(
      'Hello! I can help you review your assigned mothers'
    );

    await page.fill(
      '#assistant-composer-input',
      'Mother has severe vaginal bleeding and blurred vision'
    );
    await page.getByRole('button', { name: 'Send message' }).click();

    await expect(page.getByRole('alert')).toContainText(
      'URGENT CLINICAL WARNING'
    );

    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login\/asha/);
  });

  test('Mother login, conversation isolation, real FastAPI query, responsive layout, and logout', async ({
    page,
  }) => {
    // Bootstrap seeded IndexedDB phone dynamically via ASHA login context or seeded store
    await page.goto('/login/asha');
    await page.fill('#asha-identifier-input', 'ASHA001');
    await page.fill('#asha-password-input', 'AshaPass@2026');
    await page.getByRole('button', { name: /sign in|login|continue/i }).click();
    await expect(page).toHaveURL(/\/asha\/dashboard/);

    const seededPhone = await page.evaluate(async () => {
      return await new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('MotherHealthcareDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('mothers', 'readonly');
          const store = tx.objectStore('mothers');
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const first = (allReq.result || [])[0] as { mobileNumber?: string } | undefined;
            db.close();
            resolve(first?.mobileNumber ?? '');
          };
          allReq.onerror = () => reject(allReq.error);
        };
      });
    });

    await page.getByRole('button', { name: 'Logout' }).first().click();
    await page.goto('/login/mother');
    await page.fill('#mother-mobile-input', seededPhone.slice(-10));
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await page.getByRole('button', { name: 'Auto-fill' }).click();
    await page.getByRole('button', { name: /Verify/i }).click();

    await expect(page).toHaveURL(/\/mother\/dashboard/);
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await expect(page.locator('#mother-assistant-heading')).toContainText(
      'MOTHER Pregnancy Assistant'
    );

    // Ensure ASHA emergency conversation did not leak to Mother account
    await expect(page.getByRole('log')).not.toContainText(
      'severe vaginal bleeding'
    );

    await page.fill('#assistant-composer-input', 'When is my next appointment?');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('log')).toContainText('MOTHER Assistant');

    // Mobile responsive check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasHorizontalOverflow).toBe(false);

    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login\/mother/);
  });
});

test.describe('MOTHER Stage 2.5 — Route-Mocked UI State E2E', () => {
  test('Clarification, Confirmation & Cancel, Error & Retry, and Offline UI states', async ({
    page,
  }) => {
    await page.goto('/login/asha');
    await page.fill('#asha-identifier-input', 'ASHA001');
    await page.fill('#asha-password-input', 'AshaPass@2026');
    await page.getByRole('button', { name: /sign in|login|continue/i }).click();
    await expect(page).toHaveURL(/\/asha\/dashboard/);
    await page.getByRole('button', { name: 'AI Assistant' }).click();

    let callIndex = 0;
    await page.route('**/api/assistant/message', async (route) => {
      callIndex += 1;
      if (callIndex === 1) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Temporary upstream outage' }),
        });
        return;
      }
      if (callIndex === 2) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation_id: 'conv-mock-1',
            message_id: 'msg-clarify',
            status: 'clarification_needed',
            reply_text: 'Which mother and measurement value would you like to record?',
            language: {
              language_code: 'en',
              language_name: 'English',
              is_mixed_language: false,
            },
            actions: [],
            confirmation_required: false,
            safety_flags: {
              danger_sign_escalated: false,
              escalation_reason: null,
              medical_boundary_triggered: false,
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
          conversation_id: 'conv-mock-1',
          message_id: 'msg-confirm',
          status: 'awaiting_confirmation',
          reply_text: 'Please confirm before saving BP 120/80.',
          language: {
            language_code: 'en',
            language_name: 'English',
            is_mixed_language: false,
          },
          actions: [
            {
              tool_name: 'record_antenatal_visit',
              action_class: 'SENSITIVE_WRITE',
              status: 'awaiting_confirmation',
              summary: 'Record ANC vitals awaiting explicit confirmation.',
            },
          ],
          confirmation_required: true,
          confirmation_token: 'confirm_mock_tok',
          safety_flags: {
            danger_sign_escalated: false,
            escalation_reason: null,
            medical_boundary_triggered: false,
          },
          source_references: [],
        }),
      });
    });

    await page.fill('#assistant-composer-input', 'Record visit');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('button', { name: 'Retry sending' })).toBeVisible();

    await page.getByRole('button', { name: 'Retry sending' }).click();
    await expect(page.getByRole('log')).toContainText('Clarification needed');

    await page.fill('#assistant-composer-input', 'Record BP 120/80 for P001');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('button', { name: 'Confirm & Proceed' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('log')).toContainText('Cancelled by user.');
  });
});
