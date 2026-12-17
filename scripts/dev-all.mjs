import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
const agentEnvPath = path.join(rootDir, 'agent', '.env');
const pythonCmd = process.env.MOTHER_PYTHON_BIN || 'python';
const apiOnly = process.argv.includes('--api-only');
const apiPort = process.env.MOTHER_API_PORT || '8000';
const uiPort = process.env.MOTHER_UI_PORT || '5173';

const children = [];
let shuttingDown = false;

function prefixLines(stream, label) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        console.log(`${label} ${line}`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      console.log(`${label} ${buffer}`);
      buffer = '';
    }
  });
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }

  setTimeout(() => {
    process.exit(exitCode);
  }, 250);
}

function startProcess(label, command, args, extraEnv = {}) {
  const child = spawn(command, args, {
    cwd: rootDir,
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  prefixLines(child.stdout, label);
  prefixLines(child.stderr, label);

  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(
        `${label} exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'}). Stopping all services.`
      );
      shutdown(typeof code === 'number' && code !== 0 ? code : 1);
    }
  });

  children.push(child);
  return child;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const uvicornArgs = [
  '-m',
  'uvicorn',
  'ml.api.app:app',
  '--host',
  '127.0.0.1',
  '--port',
  apiPort,
];
if (fs.existsSync(agentEnvPath)) {
  uvicornArgs.push('--env-file', agentEnvPath);
  console.log('Detected agent/.env -> loading server LLM/Auth/Speech config into API process.');
} else {
  console.log('No agent/.env found -> starting API in safe unconfigured AI fallback mode.');
}

if (apiOnly) {
  console.log(`Starting Mother ML + Assistant API (127.0.0.1:${apiPort})...`);
  startProcess('[ml-api]', pythonCmd, uvicornArgs);
} else {
  console.log(`Starting Mother ML + Assistant API (127.0.0.1:${apiPort}) and Vite Frontend (localhost:${uiPort})...`);
  startProcess('[ml-api]', pythonCmd, uvicornArgs);
  startProcess(
    '[frontend]',
    process.execPath,
    [viteBin, '--port', uiPort],
    { MOTHER_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}` }
  );
}
