import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const isLive = process.argv.includes('--live');
const apiPort = process.env.MOTHER_47_API_PORT || '8027';
const uiPort = process.env.MOTHER_47_UI_PORT || '4187';
const apiUrl = `http://127.0.0.1:${apiPort}`;
const uiUrl = `http://127.0.0.1:${uiPort}`;
const agentEnvPath = path.join(rootDir, 'agent', '.env');
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
const playwrightCli = path.join(rootDir, 'node_modules', 'playwright', 'cli.js');
const pythonCmd = process.env.MOTHER_PYTHON_BIN || 'python';

const BROWSER_TARGETS = [
  {
    name: 'Desktop Chromium',
    executablePath: fs.existsSync(
      'C:\\Users\\sree6\\AppData\\Local\\ms-playwright\\chromium-1208\\chrome-win64\\chrome.exe'
    )
      ? 'C:\\Users\\sree6\\AppData\\Local\\ms-playwright\\chromium-1208\\chrome-win64\\chrome.exe'
      : undefined,
    specArgs: ['e2e/stage4_7_full_e2e.playwright.spec.ts'],
  },
  {
    name: 'Desktop Microsoft Edge',
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    specArgs: ['e2e/stage4_7_full_e2e.playwright.spec.ts', '-g', 'Phase 1, 3, 4 & 5'],
  },
  {
    name: 'Desktop Google Chrome',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    specArgs: ['e2e/stage4_7_full_e2e.playwright.spec.ts', '-g', 'Phase 1, 3, 4 & 5'],
  },
];

const children = [];

function startBg(label, cmd, args, extraEnv = {}) {
  const child = spawn(cmd, args, {
    cwd: rootDir,
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => {
    const t = d.toString().trim();
    if (t) process.stdout.write(`[${label}] ${t}\n`);
  });
  child.stderr.on('data', (d) => {
    const t = d.toString().trim();
    if (t && !t.includes('DeprecationWarning')) process.stderr.write(`[${label}] ${t}\n`);
  });
  children.push(child);
  return child;
}

async function waitForHttpOk(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.text();
    } catch {
      // Retry
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function stopChildren() {
  for (const ch of children) {
    if (!ch.killed) ch.kill('SIGTERM');
  }
}

async function main() {
  const uvicornArgs = [
    '-m',
    'uvicorn',
    'ml.api.app:app',
    '--host',
    '127.0.0.1',
    '--port',
    apiPort,
    '--log-level',
    'warning',
  ];
  if (fs.existsSync(agentEnvPath)) {
    uvicornArgs.push('--env-file', agentEnvPath);
  }

  startBg('fastapi', pythonCmd, uvicornArgs);
  const healthRaw = await waitForHttpOk(`${apiUrl}/api/assistant/health`, 25_000);
  const health = JSON.parse(healthRaw);

  startBg(
    'vite-preview',
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', uiPort, '--strictPort'],
    { MOTHER_API_PROXY_TARGET: apiUrl }
  );
  await waitForHttpOk(uiUrl, 15_000);

  const matrixResults = [];
  for (const target of BROWSER_TARGETS) {
    if (target.executablePath && !fs.existsSync(target.executablePath)) {
      matrixResults.push({
        browser: target.name,
        status: 'BLOCKED',
        reason: `Binary missing at ${target.executablePath}`,
      });
      continue;
    }

    const tmpCfg = path.join(rootDir, '.tmp-stage47-pw.config.mjs');
    const cfgContent = `export default {
  testDir: './e2e',
  timeout: 150000,
  expect: { timeout: 15000 },
  retries: 0,
  workers: 1,
  use: {
    baseURL: '${uiUrl}',
    headless: true,
    launchOptions: ${target.executablePath ? `{ executablePath: ${JSON.stringify(target.executablePath)} }` : 'undefined'},
    actionTimeout: 12000,
    navigationTimeout: 20000,
    viewport: { width: 1280, height: 800 },
  },
};`;
    fs.writeFileSync(tmpCfg, cfgContent, 'utf-8');

    const jsonOut = path.join(rootDir, '.tmp-stage47-pw.json');
    const pwRes = spawnSync(
      process.execPath,
      [playwrightCli, 'test', '-c', tmpCfg, ...target.specArgs, '--reporter=list,json'],
      {
        cwd: rootDir,
        env: {
          ...process.env,
          PLAYWRIGHT_JSON_OUTPUT_NAME: jsonOut,
          ...(isLive && target.name === 'Desktop Chromium'
            ? { MOTHER_LLM_LIVE_TEST_ENABLED: 'true' }
            : {}),
        },
        encoding: 'utf-8',
      }
    );

    if (pwRes.stdout) process.stdout.write(pwRes.stdout);
    if (pwRes.stderr) process.stderr.write(pwRes.stderr);

    let cases = [];
    if (fs.existsSync(jsonOut)) {
      const parsed = JSON.parse(fs.readFileSync(jsonOut, 'utf-8'));
      const collect = (suites) => {
        for (const s of suites || []) {
          for (const sp of s.specs || []) {
            for (const t of sp.tests || []) {
              const r = (t.results || [])[t.results.length - 1];
              cases.push({
                title: sp.title,
                status:
                  r?.status === 'passed'
                    ? 'PASS'
                    : r?.status === 'skipped'
                      ? 'NOT TESTED'
                      : 'FAIL',
                duration_ms: r?.duration ?? 0,
                error: r?.error?.message ? String(r.error.message).slice(0, 400) : null,
              });
            }
          }
          collect(s.suites);
        }
      };
      collect(parsed.suites);
      fs.unlinkSync(jsonOut);
    }
    if (fs.existsSync(tmpCfg)) fs.unlinkSync(tmpCfg);

    const perfLines = (pwRes.stdout || '')
      .split(/\r?\n/)
      .filter((l) => l.includes('[STAGE47_'))
      .map((l) => l.replace(/^.*\[STAGE47_[^\]]+\]\s*/, ''));

    matrixResults.push({
      browser: target.name,
      exit_code: pwRes.status ?? 1,
      status: pwRes.status === 0 ? 'PASS' : 'FAIL',
      cases,
      captured_telemetry: perfLines,
    });
  }

  const finalSummary = {
    stage: '4.7',
    executed_at_utc: new Date().toISOString(),
    live_gemini_enabled: isLive,
    backend_health: {
      status: health.status,
      llm_provider: health.llm_provider,
      llm_model: health.llm_model,
      llm_configured: health.llm_configured,
      auth_mode: health.auth_mode,
    },
    browser_matrix: matrixResults,
    physical_android_device_hardware: {
      status: 'BLOCKED',
      reason: 'No physical Android hardware or ADB device connected; Android mobile verified via Chromium 390x844 mobile layout emulation.',
    },
  };

  fs.writeFileSync(
    path.join(rootDir, 'final_regression_results.json'),
    `${JSON.stringify(finalSummary, null, 2)}\n`,
    'utf-8'
  );

  stopChildren();
  const anyFail = matrixResults.some((m) => m.status === 'FAIL');
  process.exit(anyFail ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  stopChildren();
  process.exit(1);
});
