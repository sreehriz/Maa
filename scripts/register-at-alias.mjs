import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const rootDir = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const basePath = path.resolve(rootDir, 'src', specifier.slice(2));
      const candidates = [basePath, `${basePath}.ts`, `${basePath}.tsx`, `${basePath}/index.ts`];
      const match = candidates.find((p) => existsSync(p));
      if (match) {
        return nextResolve(pathToFileURL(match).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
