import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const isLive = process.argv.includes('--live');
const apiPort = process.env.MOTHER_VERIFY_API_PORT || '8038';
const uiPort = process.env.MOTHER_VERIFY_UI_PORT || '4198';
const apiUrl = `http://127.0.0.1:${apiPort}`;
const uiUrl = `http://127.0.0.1:${uiPort}`;
const agentEnvPath = path.join(rootDir, 'agent', '.env');
const pythonCmd = process.env.MOTHER_PYTHON_BIN || 'python';
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
const playwrightCli = path.join(rootDir, 'node_modules', 'playwright', 'cli.js');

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
    const buildRes = spawnSync(process.execPath, [viteBin, 'build'], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    if (buildRes.status !== 0) process.exit(buildRes.status ?? 1);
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

  startBg('fastapi', pythonCmd, uvicornArgs);
  await waitForHttpOk(`${apiUrl}/api/assistant/health`, 25_000);

  startBg(
    'vite-preview',
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', uiPort, '--strictPort'],
    { MOTHER_API_PROXY_TARGET: apiUrl }
  );
  await waitForHttpOk(uiUrl, 15_000);

  const pwEnv = {
    ...process.env,
    MOTHER_E2E_BASE_URL: uiUrl,
    ...(isLive ? { MOTHER_LLM_LIVE_TEST_ENABLED: 'true' } : {}),
  };

  const pwRes = spawnSync(
    process.execPath,
    [playwrightCli, 'test', 'e2e/verify_asha_basic_commands.playwright.spec.ts', '--reporter=list'],
    { cwd: rootDir, env: pwEnv, stdio: 'inherit' }
  );
  process.exitCode = pwRes.status ?? 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => stopChildren());
