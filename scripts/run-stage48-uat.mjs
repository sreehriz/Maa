import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const isLive = process.argv.includes('--live');
const apiPort = process.env.MOTHER_UAT_API_PORT || '8019';
const uiPort = process.env.MOTHER_UAT_UI_PORT || '4179';
const apiUrl = `http://127.0.0.1:${apiPort}`;
const uiUrl = `http://127.0.0.1:${uiPort}`;
const agentEnvPath = path.join(rootDir, 'agent', '.env');
const pythonCmd = process.env.MOTHER_PYTHON_BIN || 'python';
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
const playwrightCli = path.join(rootDir, 'node_modules', 'playwright', 'cli.js');
const resultsOutPath = path.join(rootDir, 'stage_4_8_test_results.json');

const children = [];

function startBg(label, cmd, args, extraEnv = {}) {
  const child = spawn(cmd, args, {
    cwd: rootDir,
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => {
    const text = d.toString().trim();
    if (text) process.stdout.write(`[${label}] ${text}\n`);
  });
  child.stderr.on('data', (d) => {
    const text = d.toString().trim();
    if (text && !text.includes('DeprecationWarning')) {
      process.stderr.write(`[${label}] ${text}\n`);
    }
  });
  children.push(child);
  return child;
}

async function waitForHttpOk(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.text();
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function stopChildren() {
  for (const ch of children) {
    if (!ch.killed) {
      ch.kill('SIGTERM');
    }
  }
}

async function main() {
  if (!fs.existsSync(path.join(rootDir, 'dist', 'index.html'))) {
    console.log('Building production frontend bundle (dist/) before starting preview server...');
    const buildRes = spawnSync(process.execPath, [path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    if (buildRes.status !== 0) {
      process.exit(buildRes.status ?? 1);
    }
  }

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

  console.log(`Starting isolated FastAPI server at ${apiUrl}...`);
  startBg('fastapi', pythonCmd, uvicornArgs);
  const healthRaw = await waitForHttpOk(`${apiUrl}/api/assistant/health`, 25_000);
  const healthJson = JSON.parse(healthRaw);
  console.log(
    `Backend health: status=${healthJson.status}, provider=${healthJson.llm_provider}, model=${healthJson.llm_model}, llm_configured=${healthJson.llm_configured}`
  );

  console.log(`Starting Vite preview server at ${uiUrl} (proxy -> ${apiUrl})...`);
  startBg(
    'vite-preview',
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', uiPort, '--strictPort'],
    { MOTHER_API_PROXY_TARGET: apiUrl }
  );
  await waitForHttpOk(uiUrl, 15_000);

  const specs = isLive
    ? [
        'e2e/stage4_8_live_gemini.playwright.spec.ts',
        'e2e/stage4_8_deterministic_ui.playwright.spec.ts',
      ]
    : ['e2e/stage4_8_deterministic_ui.playwright.spec.ts'];

  console.log(`Running Playwright (${isLive ? 'LIVE + DETERMINISTIC' : 'DETERMINISTIC ONLY'})...`);
  const pwEnv = {
    ...process.env,
    MOTHER_E2E_BASE_URL: uiUrl,
    ...(isLive ? { MOTHER_LLM_LIVE_TEST_ENABLED: 'true' } : {}),
  };

  const jsonTempPath = path.join(rootDir, '.stage48-playwright-raw.json');
  const pwRes = spawnSync(
    process.execPath,
    [playwrightCli, 'test', ...specs, '--reporter=list,json'],
    {
      cwd: rootDir,
      env: {
        ...pwEnv,
        PLAYWRIGHT_JSON_OUTPUT_NAME: jsonTempPath,
      },
      stdio: 'inherit',
    }
  );

  let testCases = [];
  if (fs.existsSync(jsonTempPath)) {
    try {
      const rawPw = JSON.parse(fs.readFileSync(jsonTempPath, 'utf-8'));
      const collectSpecs = (suites) => {
        for (const s of suites || []) {
          for (const sp of s.specs || []) {
            for (const t of sp.tests || []) {
              const r = (t.results || [])[t.results.length - 1];
              const mappedStatus =
                r?.status === 'passed'
                  ? 'PASS'
                  : r?.status === 'skipped'
                    ? 'NOT TESTED'
                    : 'FAIL';
              testCases.push({
                suite: s.title || '',
                title: sp.title || '',
                status: mappedStatus,
                duration_ms: r?.duration ?? 0,
                error: r?.error?.message ? String(r.error.message).slice(0, 400) : null,
              });
            }
          }
          collectSpecs(s.suites);
        }
      };
      collectSpecs(rawPw.suites);
    } finally {
      fs.unlinkSync(jsonTempPath);
    }
  }

  // Generate sanitized structured results JSON without exposing secrets
  const structuredSummary = {
    stage: '4.8',
    executed_at_utc: new Date().toISOString(),
    mode: isLive ? 'live_gemini_and_deterministic_ui' : 'deterministic_ui_only',
    backend_health_snapshot: {
      status: healthJson.status,
      llm_provider: healthJson.llm_provider,
      llm_model: healthJson.llm_model,
      llm_configured: healthJson.llm_configured,
      auth_mode: healthJson.auth_mode,
      persistence_adapter: healthJson.persistence_adapter,
    },
    playwright_exit_code: pwRes.status ?? 1,
    specs_executed: specs,
    summary: {
      total: testCases.length,
      passed: testCases.filter((c) => c.status === 'PASS').length,
      failed: testCases.filter((c) => c.status === 'FAIL').length,
      not_tested: testCases.filter((c) => c.status === 'NOT TESTED').length,
    },
    test_cases: testCases,
    screenshots_dir: 'e2e/screenshots/stage4_8',
    screenshots_present: fs.existsSync(path.join(rootDir, 'e2e', 'screenshots', 'stage4_8'))
      ? fs.readdirSync(path.join(rootDir, 'e2e', 'screenshots', 'stage4_8')).sort()
      : [],
  };
  fs.writeFileSync(resultsOutPath, `${JSON.stringify(structuredSummary, null, 2)}\n`, 'utf-8');

  stopChildren();
  process.exit(pwRes.status ?? 1);
}

main().catch((err) => {
  console.error(err);
  stopChildren();
  process.exit(1);
});
