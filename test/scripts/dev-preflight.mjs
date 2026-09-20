import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const force = process.env.LILKA_DEV_FORCE_PREFLIGHT === 'true';
const cachePath = resolve('.lilka/cache/dev-preflight.json');

function newestMtime(paths) {
  let newest = 0;
  for (const filePath of paths) {
    if (!existsSync(filePath)) return Number.POSITIVE_INFINITY;
    newest = Math.max(newest, statSync(filePath).mtimeMs);
  }
  return newest;
}

function fingerprintViteOptimize() {
  const hash = createHash('sha256');
  for (const filePath of [resolve('src/client/lilka/vite.config.ts'), resolve('package.json')]) {
    hash.update(filePath);
    hash.update('\0');
    if (existsSync(filePath)) hash.update(readFileSync(filePath));
  }
  return hash.digest('hex');
}

function runBunScript(script, label) {
  const result = spawnSync('bun', ['run', script], { stdio: 'inherit', env: { ...process.env, LILKA_COMPACT_LOGS: 'true' } });
  if (result.status !== 0) process.exit(result.status ?? 1);
  console.log(`[dev-preflight] ran ${label}`);
}

function logDebug(message, data) {
  // #region agent log
  fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
    body: JSON.stringify({
      sessionId: '853203',
      runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
      hypothesisId: 'A',
      location: 'test/scripts/dev-preflight.mjs',
      message,
      data,
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
}

const generateInputs = [
  resolve('scripts/ci/prepare-trpc.mjs'),
  resolve('src/server/lilka/app.module.ts'),
  resolve('src/server/api/app.module.ts'),
];
const generateOutputs = [resolve('src/client/lilka/trpc/server.ts'), resolve('src/client/lilka/trpc/api.ts')];

runBunScript('build:harness-fs', 'build:harness-fs');

const generateStale = force || newestMtime(generateOutputs) < newestMtime(generateInputs);
if (generateStale) {
  runBunScript('generate', 'generate');
} else {
  console.log('[dev-preflight] skipped generate (tRPC artifacts up to date)');
}
logDebug('dev-preflight-generate', { skipped: !generateStale, forced: force });

const viteFingerprint = fingerprintViteOptimize();
let cached = {};
if (existsSync(cachePath)) {
  try {
    cached = JSON.parse(readFileSync(cachePath, 'utf8'));
  } catch {
    cached = {};
  }
}
const viteDepsDir = resolve('node_modules/.vite');
const viteOptimizeStale = force || cached.viteOptimizeFingerprint !== viteFingerprint || !existsSync(viteDepsDir);
if (viteOptimizeStale) {
  runBunScript('dev:optimize', 'dev:optimize');
  mkdirSync(resolve('.lilka/cache'), { recursive: true });
  writeFileSync(cachePath, JSON.stringify({ viteOptimizeFingerprint: viteFingerprint }, null, 2));
} else {
  console.log('[dev-preflight] skipped dev:optimize (cache hit)');
}
logDebug('dev-preflight-vite-optimize', { skipped: !viteOptimizeStale, forced: force, viteFingerprint });
