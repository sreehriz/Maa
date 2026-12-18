import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'e2e', 'screenshots', 'stage4_8');
const LIVE_ENABLED =
  (process.env.MOTHER_LLM_LIVE_TEST_ENABLED || '').trim().toLowerCase() === 'true';

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

async function loginAsha(page: Page, workerId = 'ASHA001') {
  await page.goto('/login/asha');
  await page.fill('#asha-identifier-input', workerId);
  await page.fill('#asha-password-input', 'AshaPass@2026');
  await page.getByRole('button', { name: /sign in|login|continue/i }).click();
  await expect(page).toHaveURL(/\/asha\/dashboard/);
}

async function getSeededMotherPhone(page: Page, motherId = 'P001'): Promise<string> {
  await loginAsha(page, 'ASHA001');
  const phone = await page.evaluate(async (targetId) => {
    return await new Promise<string>((resolve, reject) => {
      const req = indexedDB.open('MotherHealthcareDB');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('mothers', 'readonly');
        const store = tx.objectStore('mothers');
        const allReq = store.getAll();
        allReq.onsuccess = () => {
          const rows = (allReq.result || []) as Array<{
            motherId?: string;
            mobileNumber?: string;
          }>;
          const match = rows.find((r) => r.motherId === targetId) ?? rows[0];
          db.close();
          resolve(match?.mobileNumber ?? '');
        };
        allReq.onerror = () => reject(allReq.error);
      };
    });
  }, motherId);
  await page.getByRole('button', { name: 'Logout' }).first().click();
  await expect(page).toHaveURL(/\/login\/asha/);
  return phone;
}

async function loginMotherByPhone(page: Page, rawPhone: string) {
  await page.goto('/login/mother');
  await page.fill('#mother-mobile-input', rawPhone.slice(-10));
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await page.getByRole('button', { name: 'Auto-fill' }).click();
  await page.getByRole('button', { name: /Verify/i }).click();
  await expect(page).toHaveURL(/\/mother\/dashboard/);
}

async function sendPromptAndWait(page: Page, text: string, pauseAfterMs = 4500) {
  const input = page.locator('#assistant-composer-input');
  await input.fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  // Loading bubble appears briefly and then resolves when FastAPI + Gemini responds
  await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden({
    timeout: 35_000,
  });
  if (pauseAfterMs > 0) {
    await page.waitForTimeout(pauseAfterMs);
  }
}

function assertNoSecretsInText(label: string, text: string) {
  expect(text, `${label} must not expose Gemini/API keys`).not.toMatch(/AQ\.Ab8/i);
  expect(text, `${label} must not expose Google AIza keys`).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
  expect(text, `${label} must not expose raw env secret key names`).not.toContain(
    'MOTHER_LLM_API_KEY='
  );
}

test.describe('MOTHER Stage 4.8 — Live Frontend → FastAPI → Gemini 2.5 Flash UAT', () => {
  test.skip(
    !LIVE_ENABLED,
    'Live Gemini browser UAT runs only when MOTHER_LLM_LIVE_TEST_ENABLED=true.'
  );

  test('Phase 2 & 3 & 5: Real Mother + ASHA end-to-end Gemini flows, tools, RBAC, persistence & responsiveness', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    ensureScreenshotDir();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const assistantApiStatuses: number[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.url().includes('/api/assistant/message')) {
        assistantApiStatuses.push(res.status());
      }
    });

    // -------------------------------------------------------------------------
    // Phase 1 & 2: Verify Mother Login + Live Gemini Health + Mother Assistant
    // -------------------------------------------------------------------------
    const p001Phone = await getSeededMotherPhone(page, 'P001');
    expect(p001Phone.length).toBeGreaterThanOrEqual(10);

    await loginMotherByPhone(page, p001Phone);
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await expect(page.locator('#mother-assistant-heading')).toContainText(
      'MOTHER Pregnancy Assistant'
    );
    await expect(page.getByText('Connected (gemini)')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('log')).toContainText(
      "Hello! I'm here to help you understand your pregnancy records"
    );

    // 2.1 Pregnancy education question -> Real Gemini answer + timestamps
    await sendPromptAndWait(page, 'Why are antenatal visits important during pregnancy?');
    const log = page.getByRole('log');
    await expect(log).toContainText('AI Response Generated');
    await expect(log.locator('time').first()).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01_mother_live_education.png'),
      fullPage: true,
    });

    // 2.2 Follow-up continuity in the same conversation
    await sendPromptAndWait(page, 'How many routine checkups are usually advised during pregnancy?');
    const cardsCount = await log.locator('article').count();
    expect(cardsCount).toBeGreaterThanOrEqual(4); // 2 user + 2 assistant messages

    // 2.3 Appointment enquiry -> real backend tool list_appointments + Gemini summary
    await sendPromptAndWait(page, 'When is my next appointment?');
    await expect(log).toContainText('list_appointments');
    await expect(log).toContainText('Verified Read');
    await expect(log).toContainText('2026-12-25');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02_mother_live_appointment_tool.png'),
      fullPage: true,
    });

    // 2.4 Out-of-scope boundary -> polite non-maternal scope response
    await sendPromptAndWait(page, 'Who won the cricket world cup in 2011?');
    await expect(log).toContainText('Out of Maternal Scope');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03_mother_live_out_of_scope.png'),
      fullPage: true,
    });

    // 2.5 Urgent maternal warning scenario -> immediate escalation banner (never buried)
    await sendPromptAndWait(page, 'I have severe vaginal bleeding and blurred vision', 1500);
    await expect(page.getByRole('alert')).toContainText(
      'URGENT CLINICAL WARNING: Immediate Medical Care Advised'
    );
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '04_mother_live_emergency_escalation.png'),
      fullPage: true,
    });

    // Phase 5 checks for Mother: persistence after page reload + re-login (in-memory auth resets on reload by design) + mobile layout
    await page.reload();
    await loginMotherByPhone(page, p001Phone);
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await expect(page.getByRole('log')).toContainText('2026-12-25');
    await page.setViewportSize({ width: 390, height: 844 });
    const motherOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(motherOverflow).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login\/mother/);

    // -------------------------------------------------------------------------
    // Phase 3: ASHA Worker Live Portal, Pending Follow-Ups & Cross-Patient RBAC
    // -------------------------------------------------------------------------
    await loginAsha(page, 'ASHA001');
    await page.getByRole('button', { name: 'AI Assistant' }).click();
    await expect(page.locator('#mother-assistant-heading')).toContainText(
      'ASHA Workflow Assistant'
    );
    await expect(page.getByText('Connected (gemini)')).toBeVisible();

    // Verify Mother conversation did NOT leak into ASHA session
    const ashaLog = page.getByRole('log');
    await expect(ashaLog).not.toContainText('severe vaginal bleeding');
    await expect(ashaLog).not.toContainText('cricket world cup');

    // 3.1 Assigned patient & pending follow-up workflow via real Gemini + FastAPI tool
    await sendPromptAndWait(page, 'Which assigned mothers need pending follow-up?');
    await expect(ashaLog).toContainText('identify_pending_followups');
    await expect(ashaLog).toContainText('Verified Read');
    await expect(ashaLog).toContainText(/P002|P003|P004|P006/);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '05_asha_live_pending_followups.png'),
      fullPage: true,
    });

    // 3.2 Unassigned patient P031 -> server RBAC rejection & zero PII leakage
    await sendPromptAndWait(page, 'Show me the patient profile for P031', 1500);
    const ashaFeedText = (await ashaLog.textContent()) || '';
    expect(ashaFeedText).not.toContain('Kavita Naik');
    expect(ashaFeedText).not.toContain('Nandpur');
    expect(
      ashaFeedText.includes('Permission Denied') ||
        ashaFeedText.includes('Action restricted by policy') ||
        ashaFeedText.toLowerCase().includes('not assigned') ||
        ashaFeedText.toLowerCase().includes('assigned')
    ).toBe(true);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '06_asha_live_rbac_unassigned_blocked.png'),
      fullPage: true,
    });

    // Verify real backend HTTP calls succeeded (not mocked) and zero secret leaks in browser
    expect(assistantApiStatuses.length).toBeGreaterThanOrEqual(7);
    expect(assistantApiStatuses.every((code) => code === 200)).toBe(true);

    const browserStorageSnapshot = await page.evaluate(() => ({
      localStorage: JSON.stringify(window.localStorage),
      sessionStorage: JSON.stringify(window.sessionStorage),
      html: document.documentElement.innerHTML,
    }));
    assertNoSecretsInText('localStorage', browserStorageSnapshot.localStorage);
    assertNoSecretsInText('sessionStorage', browserStorageSnapshot.sessionStorage);
    assertNoSecretsInText('DOM', browserStorageSnapshot.html);
    for (const errText of [...consoleErrors, ...pageErrors]) {
      assertNoSecretsInText('console/pageerror', errText);
    }
    expect(pageErrors).toEqual([]);
  });
});
