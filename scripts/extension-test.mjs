/* npm run extension:test: the extension's rules, checked without a browser.
   Bundles extension/src/logic.test.ts with esbuild (part of Vite) and runs it
   with Node's test runner. */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'sl-ext-test-'));
const out = join(dir, 'logic.test.mjs');
try {
  await build({ entryPoints: ['extension/src/logic.test.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning' });
  execFileSync(process.execPath, ['--test', out], { stdio: 'inherit' });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
