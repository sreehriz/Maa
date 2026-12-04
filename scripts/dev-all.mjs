import { spawn } from 'node:child_process';
import path from 'node:path';

const rootDir = process.cwd();
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
const pythonCmd = process.env.MOTHER_PYTHON_BIN || 'python';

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

function startProcess(label, command, args) {
  const child = spawn(command, args, {
    cwd: rootDir,
    env: process.env,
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

console.log('Starting Mother ML API (127.0.0.1:8000) and Vite Frontend (localhost:5173)...');
startProcess('[ml-api]', pythonCmd, [
  '-m',
  'uvicorn',
  'ml.api.app:app',
  '--host',
  '127.0.0.1',
  '--port',
  '8000',
]);
startProcess('[frontend]', process.execPath, [viteBin, '--port', '5173']);
