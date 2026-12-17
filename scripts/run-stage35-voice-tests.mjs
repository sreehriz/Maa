import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const rootDir = process.cwd();
const result = spawnSync(
  process.execPath,
  [
    '--import',
    pathToFileURL(path.resolve(rootDir, 'scripts/register-at-alias.mjs')).href,
    '--test',
    path.resolve(rootDir, 'scripts/__tests__/assistantStage35Voice.test.ts'),
  ],
  { cwd: rootDir, stdio: 'inherit' }
);

process.exit(result.status ?? 1);
