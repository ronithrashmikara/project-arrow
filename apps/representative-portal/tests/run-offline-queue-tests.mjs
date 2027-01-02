import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const cacheRoot = resolve('node_modules/.cache');
mkdirSync(cacheRoot, { recursive: true });
const tempDir = mkdtempSync(join(cacheRoot, 'arrow-offline-queue-tests-'));
const outfile = join(tempDir, 'offlineQueue.test.mjs');

try {
  await build({
    entryPoints: [resolve('tests/offlineQueue.test.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    packages: 'external',
  });

  const result = spawnSync(process.execPath, ['--test', outfile], {
    stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
