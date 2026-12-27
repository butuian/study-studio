/**
 * Zero-dependency test runner: bundles tests/core.test.ts via esbuild and runs it with Node's native test runner.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

const rootDir = path.resolve(import.meta.dirname, '..');
const outFile = path.join(rootDir, '.tmp-core.test.cjs');

try {
  await build({
    entryPoints: [path.join(rootDir, 'tests', 'core.test.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron', 'node:test', 'node:assert/strict'],
    outfile: outFile,
  });

  execFileSync(process.execPath, ['--test', outFile], {
    stdio: 'inherit',
    cwd: rootDir,
  });
} finally {
  if (fs.existsSync(outFile)) {
    fs.unlinkSync(outFile);
  }
}
