import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const registerHref = pathToFileURL(
  path.resolve(process.cwd(), 'scripts', 'register-at-alias.mjs')
).href;

const res = spawnSync(
  process.execPath,
  [
    '--experimental-strip-types',
    `--import=${registerHref}`,
    '--test',
    'scripts/__tests__/conversationalAi2Voice.test.ts',
  ],
  { stdio: 'inherit' }
);

process.exit(res.status ?? 1);
