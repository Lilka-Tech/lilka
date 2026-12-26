import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const force = process.env.LILKA_DEV_FORCE_PREFLIGHT === 'true';
const cacheDir = resolve('node_modules/.cache/lilka');
const cachePath = resolve(cacheDir, 'dev-preflight.json');

async function loadDevStackManager() {
  try {
    return await import('./dev-stack-manager.mjs');
  } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND') return null;
    throw error;
  }
}

async function assertDevPortsAvailable() {
  if (process.env.LILKA_DEV_SKIP_PORT_CHECK === 'true') return;

  const devStack = await loadDevStackManager();
  if (!devStack) return;
  const { getDevStackStatus, reclaimStaleOwnedDevStack } = devStack;

  const status = await getDevStackStatus();
  if (status.occupiedPorts.length === 0) return;

  const currentRunnerPid = status.state?.runnerPid;
  const currentOwnerPid = Number(process.env.LILKA_DEV_OWNER_PID ?? 0);
  const ownedByCurrentInvocation = currentRunnerPid && currentOwnerPid > 1 && currentRunnerPid === currentOwnerPid;

  if (!ownedByCurrentInvocation && status.healthyReusable) {
    console.error(
      `[dev-preflight] dev stack is already running cleanly (pid=${currentRunnerPid}, ports=${status.occupiedPorts.map((entry) => entry.port).join(',')}); stop it or rerun "bun run start:dev"`,
    );
    process.exit(1);
  }

  if (status.externalListeners.length === 0 && (status.ownedListeners.length > 0 || status.state !== null)) {
    const excludePids = [process.pid, process.ppid, currentOwnerPid].filter((pid) => Number.isInteger(pid) && pid > 1);
    const reclaim = await reclaimStaleOwnedDevStack(process.env, process.cwd(), { excludePids });
    if (reclaim.reclaimed && reclaim.status.occupiedPorts.length === 0) {
      console.log('[dev-preflight] reclaimed stale dev stack processes holding development ports');
      return;
    }
  }

  const finalStatus = await getDevStackStatus();
  for (const entry of finalStatus.occupiedPorts) {
    console.error(
      `[dev-preflight] port ${entry.port} (${entry.label}) is already in use; stop the existing process first: lsof -nP -iTCP:${entry.port} -sTCP:LISTEN`,
    );
  }
  process.exit(1);
}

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

await assertDevPortsAvailable();

const generateInputs = [
  resolve('src/infrastructure/repo/scripts/ci/prepare-trpc.mjs'),
  resolve('src/server/lilka/app.module.ts'),
  resolve('src/server/api/app.module.ts'),
  resolve('src/server/apps/coding-agents/app.module.ts'),
];
const generateOutputs = [
  resolve('src/client/lilka/trpc/server.ts'),
  resolve('src/client/lilka/trpc/api.ts'),
  resolve('src/client/lilka/trpc/coding-agents.ts'),
];

runBunScript('build:harness-fs', 'build:harness-fs');
runBunScript('build:computer-use-helper', 'build:computer-use-helper');

const generateStale = force || newestMtime(generateOutputs) < newestMtime(generateInputs);
if (generateStale) {
  runBunScript('generate', 'generate');
} else {
  console.log('[dev-preflight] skipped generate (tRPC artifacts up to date)');
}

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
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cachePath, JSON.stringify({ viteOptimizeFingerprint: viteFingerprint }, null, 2));
} else {
  console.log('[dev-preflight] skipped dev:optimize (cache hit)');
}
