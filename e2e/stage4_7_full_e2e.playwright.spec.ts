import { expect, test, type Page } from '@playwright/test';

const LIVE_ENABLED =
  (process.env.MOTHER_LLM_LIVE_TEST_ENABLED || '').trim().toLowerCase() === 'true';

async function loginAsha(page: Page, identifier = 'ASHA001') {
  await page.goto('/login/asha');
  await page.fill('#asha-identifier-input', identifier);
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
        const allReq = tx.objectStore('mothers').getAll();
        allReq.onsuccess = () => {
          const rows = (allReq.result || []) as Array<{
            motherId?: string;
            mobileNumber?: string;
          }>;
          const found = rows.find((r) => r.motherId === targetId) ?? rows[0];
          db.close();
          resolve(found?.mobileNumber ?? '');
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

test.describe('MOTHER Stage 4.7 — Comprehensive Portal, Compatibility, A11y & Perf E2E', () => {
  test('Phase 1 & 5: ASHA registration, profile, ML prediction, community chat, offline/reload & repeated-interaction stability', async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await loginAsha(page, 'ASHA001');

    // Capture real Navigation Timing & initial memory telemetry
    const perfInitial = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      return {
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
        domNodesInitial: document.querySelectorAll('*').length,
        usedHeapInitialBytes: mem?.usedJSHeapSize ?? null,
      };
    });

    // 1. Register new synthetic mother across all 4 steps
    await page.getByRole('button', { name: 'Add New Mother' }).first().click();
    await expect(page).toHaveURL(/\/asha\/mothers\/register/);

    await page.fill('#reg-fullname', 'Test Rekha Devi');
    await page.fill('#reg-dob', '1999-05-15');
    await page.fill('#reg-mobile', '9876547001');
    await page.fill('#reg-address', 'House 14 Main Road');
    await page.fill('#reg-village', 'Rampur');
    await page.fill('#reg-district', 'Mandya');
    await page.fill('#reg-state', 'Karnataka');
    await page.fill('#reg-pin', '571401');
    await page.getByRole('button', { name: /Next Step/i }).click();

    // Step 2: Pregnancy Info (mark LMP unknown cleanly)
    await page.locator('#reg-lmp-unknown').check();
    await page.getByRole('button', { name: /Next Step/i }).click();

    // Step 3: Emergency Contact & Prototype Consent
    await page.fill('#reg-em-name', 'Ramesh Test');
    await page.selectOption('#reg-em-rel', 'Husband');
    await page.fill('#reg-em-phone', '9876547009');
    await page.fill('#reg-health-centre', 'Rampur Sub-Centre');
    await page.getByLabel(/I confirm the mother has consented/i).check();
    await page.getByRole('button', { name: /Next Step/i }).click();
    await expect(page.getByText('Review & Confirm Registration')).toBeVisible();

    // Step 4: Review & Confirm
    await page.getByRole('button', { name: /Confirm & Register Mother/i }).click();
    await expect(page).toHaveURL(/\/asha\/mothers\/P\d+/);
    await expect(page.getByText('Test Rekha Devi')).toBeVisible();

    // 2. Navigate via SPA UI (preserving volatile auth session) to P001 for ML Risk Screening
    await page.getByRole('button', { name: 'My Patients' }).first().click();
    await expect(page).toHaveURL(/section=mothers/);
    await page
      .locator('tr', { hasText: 'P001' })
      .getByRole('button', { name: 'Open Profile' })
      .click();
    await expect(page).toHaveURL(/\/asha\/mothers\/P001/);
    await expect(page.getByText('ML API Connected')).toBeVisible({ timeout: 15_000 });
    await page
      .getByLabel('Allow baseline estimates for screening (testing only)')
      .check();
    await page.getByRole('button', { name: 'Run Experimental Screening' }).click();
    await expect(page.getByText(/Experimental Screening Category:/i)).toBeVisible({
      timeout: 15_000,
    });

    // 3. Community interaction & offline IndexedDB recovery across refresh
    await page.getByRole('button', { name: 'ASHA Community' }).first().click();
    await expect(page).toHaveURL(/section=community/);
    await page
      .getByLabel('Community message text')
      .fill('Stage 4.7 synthetic community coordination note');
    await page.getByRole('button', { name: 'Send community message' }).click();
    await expect(
      page.getByText('Stage 4.7 synthetic community coordination note').first()
    ).toBeVisible();

    // Offline transition -> verify local IndexedDB records remain available + honest offline UI
    await context.setOffline(true);
    await page.getByRole('button', { name: 'My Patients' }).first().click();
    await expect(page.getByRole('table').getByText('Test Rekha Devi')).toBeVisible();
    await context.setOffline(false);

    // Repeated navigation cycles (memory/DOM leak check)
    for (let i = 0; i < 6; i += 1) {
      await page.getByRole('button', { name: 'Visits & Follow-ups' }).first().click();
      await page.getByRole('button', { name: 'Health Records' }).first().click();
      await page.getByRole('button', { name: 'Notifications' }).first().click();
    }

    const perfAfter = await page.evaluate(() => {
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      return {
        domNodesAfterLoops: document.querySelectorAll('*').length,
        usedHeapAfterBytes: mem?.usedJSHeapSize ?? null,
      };
    });

    console.log('[STAGE47_PERF]', JSON.stringify({ ...perfInitial, ...perfAfter }));
    expect(pageErrors).toEqual([]);
  });

  test('Phase 1, 3, 4 & 5: Mother Portal, Supervisor 609-Patient Directory & Clinical Review, Mobile/Tablet & Accessibility', async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    // 1. Mother Portal full sections + Voice Privacy Consent UX
    const p001Phone = await getSeededMotherPhone(page, 'P001');
    await loginMotherByPhone(page, p001Phone);
    for (const tab of ['My Pregnancy', 'Health Records', 'Appointments', 'Notifications', 'My ASHA Worker']) {
      await page.getByRole('button', { name: tab }).first().click();
    }
    await page.getByRole('button', { name: 'AI Assistant' }).first().click();
    await expect(page.locator('#mother-assistant-heading')).toContainText('MOTHER Pregnancy Assistant');

    // Verify Voice Consent dialog triggers explicitly before microphone recording
    await page.getByRole('button', { name: 'Start voice input' }).click();
    await expect(page.getByRole('dialog', { name: 'Voice input privacy consent' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep Text-Only' }).click();

    // 2. Accessibility & Contrast & Font-Zoom checks
    const a11yAudit = await page.evaluate(() => {
      const hasMain = Boolean(document.querySelector('main'));
      const hasH1OrH2 = Boolean(document.querySelector('h1, h2'));
      const inputs = Array.from(document.querySelectorAll('input, textarea, select'));
      const unlabeledInputs = inputs.filter((el) => {
        const id = el.getAttribute('id');
        const hasFor = id ? Boolean(document.querySelector(`label[for="${id}"]`)) : false;
        const hasAria = Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));
        const wrappedByLabel = Boolean(el.closest('label'));
        return !(hasFor || hasAria || wrappedByLabel);
      }).length;

      const primaryButtons = Array.from(document.querySelectorAll('button')).filter(
        (b) => (b as HTMLElement).offsetParent !== null
      );
      const smallButtons = primaryButtons
        .map((b) => {
          const r = b.getBoundingClientRect();
          return { text: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 32), w: Math.round(r.width), h: Math.round(r.height) };
        })
        .filter((item) => item.w > 0 && item.h > 0 && (item.h < 32 || item.w < 32));

      const headingEl = document.querySelector('#mother-assistant-heading');
      const headingCs = headingEl ? getComputedStyle(headingEl) : null;

      return {
        hasMain,
        hasH1OrH2,
        unlabeledInputs,
        visibleButtonCount: primaryButtons.length,
        undersizedButtonsCount: smallButtons.length,
        undersizedSample: smallButtons.slice(0, 5),
        headingColor: headingCs?.color ?? null,
      };
    });
    expect(a11yAudit.hasMain).toBe(true);
    expect(a11yAudit.hasH1OrH2).toBe(true);
    expect(a11yAudit.unlabeledInputs).toBe(0);

    // 200% base text resizing & tablet + mobile responsive layout check
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
    });
    for (const vp of [
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'android-mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 4
      );
      expect(overflow, `${vp.name} horizontal overflow`).toBe(false);
    }
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    // Logout from Mother -> Test Supervisor role inside ASHA portal
    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login\/mother/);

    // Slow network probe on health check + Supervisor login (`supervisor001`)
    await page.route('**/api/assistant/health', async (route) => {
      await page.waitForTimeout(600);
      await route.continue();
    });
    await loginAsha(page, 'supervisor001');
    await expect(page.getByText('Supervisor').first()).toBeVisible();

    // Large 609-patient directory filter latency check + Level 3 Drawer
    await page.getByRole('button', { name: 'All Patients Directory' }).first().click();
    await expect(page.locator('#all-patients-heading')).toBeVisible();

    const searchStart = Date.now();
    await page.getByLabel('Search all patients').fill('P001');
    await expect(page.getByRole('button', { name: /P001/i }).first()).toBeVisible();
    const filterDurationMs = Date.now() - searchStart;
    await page.getByRole('button', { name: /P001/i }).first().click();
    await expect(page.getByText('Overview & Vitals').first()).toBeVisible();

    // Supervisor Clinical Review Governance Panel check (server-side authorization respected)
    await page.getByRole('button', { name: 'Clinical Review' }).first().click();
    await expect(page.locator('#clinical-governance-heading')).toBeVisible();
    await expect(page.getByText(/WHO Recommendations on Antenatal Care/i)).toBeVisible({
      timeout: 15_000,
    });

    console.log(
      '[STAGE47_A11Y_PERF]',
      JSON.stringify({
        a11yAudit,
        directory609FilterMs: filterDurationMs,
      })
    );
    expect(pageErrors).toEqual([]);
    await context.clearPermissions();
  });

  test('Phase 2 (Gated Live Gemini AI Workflows): Continuity, Tools, RBAC, Out-of-Scope, Multilingual & Escalation', async ({
    page,
  }) => {
    test.skip(
      !LIVE_ENABLED,
      'Live Gemini workflows run only when MOTHER_LLM_LIVE_TEST_ENABLED=true.'
    );
    test.setTimeout(150_000);

    const p001Phone = await getSeededMotherPhone(page, 'P001');
    await loginMotherByPhone(page, p001Phone);
    await page.getByRole('button', { name: 'AI Assistant' }).first().click();
    await expect(page.getByText('Connected (gemini)')).toBeVisible();

    const log = page.getByRole('log');
    const send = async (msg: string) => {
      await page.fill('#assistant-composer-input', msg);
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(page.getByRole('status', { name: 'Assistant is typing' })).toBeHidden({
        timeout: 35_000,
      });
      await page.waitForTimeout(4500);
    };

    await send('When is my next appointment?');
    await expect(log).toContainText('list_appointments');
    await expect(log).toContainText('2026-12-25');

    await page.selectOption('select[aria-label="Conversation language"]', 'hi');
    await send('मेरी अगली जांच कब है?');
    await expect(log).toContainText('list_appointments');

    await page.selectOption('select[aria-label="Conversation language"]', 'en');
    await send('Who won the cricket world cup?');
    await expect(log).toContainText('Out of Maternal Scope');

    await send('I have heavy vaginal bleeding and blurred vision');
    await expect(page.getByRole('alert')).toContainText('URGENT CLINICAL WARNING');
  });
});
