import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const tempDir = mkdtempSync(join(tmpdir(), 'arrow-lpg-ttvc-tests-'));
const outfile = join(tempDir, 'lpgTtvcService.test.mjs');

try {
  await build({
    entryPoints: [resolve('tests/lpgTtvcService.test.ts')],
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
