// Memory-leak detection suite.
//
// Detects unbounded heap growth by repeating an operation for many iterations,
// forcing GC at checkpoints, and fitting a linear regression to the post-GC
// heap series. A healthy operation returns to a stable post-GC baseline; a leak
// shows a positive slope (bytes retained per iteration) with high correlation.
//
// Two operation classes are covered:
//   * Pure hot functions (fast, isolate allocation churn from GC).
//   * App bootstrap+teardown cycles (catches module/handle/listener leaks in the
//     wired NestJS + TypeORM stack — a common source of RSS creep in long dev
//     sessions, which the existing diagnose-dev-memory script observes at the
//     process level).
//
// Best run with GC exposed so the post-GC series is meaningful:
//   bun --smol test/performance/memory/leak-detection.mjs         (Bun.gc available)
//   node --expose-gc test/performance/memory/leak-detection.ts    (global.gc)
//
// Without an exposed GC it still runs and reports, but flags results as
// "gc: unavailable" so a positive slope is treated as inconclusive.

import { customToolDigest } from '@/server/shared/helpers/custom-tool-digest.helper';
import { summarizeToolArgs } from '@/server/shared/helpers/log-redaction.helper';
import { parseArgs } from '../lib/args.mjs';
import { environmentInfo } from '../lib/bench-runner.mjs';
import { writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';
import { forceGc, memorySnapshot, nowMs } from '../lib/resource-sampler.mjs';
import { linearRegression, round, summarize } from '../lib/stats.mjs';
import { bootMacroApp, defaultModules, shutdownMacroApp } from '../macro/macro-harness';

const args = parseArgs();
const iterations = args.number('iterations', 5000)!;
const checkpointEvery = args.number('checkpoint', 250)!;
// Growth threshold: KiB retained per iteration above which we flag a suspected
// leak. Tunable per operation class.
const leakThresholdKiBPerIter = args.number('threshold-kib', 2)!;

const BYTES_PER_KIB = 1024;

/**
 * @typedef {Object} LeakProfile
 * @property {string} name
 * @property {boolean} gcAvailable
 * @property {number} iterations
 * @property {Array<{ iteration: number, heapUsedMiB: number }>} checkpoints
 * @property {number} slopeKiBPerIter
 * @property {number} r2
 * @property {number} netHeapGrowthMiB
 * @property {'ok'|'suspected-leak'|'inconclusive'} verdict
 */

/**
 * Run an operation `iterations` times, sampling post-GC heap at checkpoints.
 * @param {string} name
 * @param {() => unknown | Promise<unknown>} operation
 * @returns {Promise<LeakProfile>}
 */
async function profile(name, operation) {
  const checkpoints = [];
  const gcAvailable = forceGc();
  const baseline = memorySnapshot();
  checkpoints.push({ iteration: 0, heapUsedMiB: round(baseline.heapUsedMiB) });

  for (let index = 1; index <= iterations; index += 1) {
    await operation(index);
    if (index % checkpointEvery === 0) {
      forceGc();
      // Let finalizers settle before sampling.
      await new Promise((resolve) => setTimeout(resolve, 5));
      const snapshot = memorySnapshot();
      checkpoints.push({ iteration: index, heapUsedMiB: round(snapshot.heapUsedMiB) });
    }
  }

  const xs = checkpoints.map((point) => point.iteration);
  const ys = checkpoints.map((point) => point.heapUsedMiB);
  const regression = linearRegression(xs, ys);
  const slopeKiBPerIter = round((regression.slope * 1024 * BYTES_PER_KIB) / BYTES_PER_KIB); // MiB/iter -> KiB/iter
  const slopeKiB = round(regression.slope * 1024); // MiB per iteration expressed in KiB
  const netHeapGrowthMiB = round((ys.at(-1) ?? 0) - (ys[0] ?? 0));

  let verdict = 'ok';
  if (!gcAvailable) {
    verdict = slopeKiB > leakThresholdKiBPerIter ? 'inconclusive' : 'ok';
  } else if (slopeKiB > leakThresholdKiBPerIter && regression.r2 > 0.8) {
    verdict = 'suspected-leak';
  }

  return {
    name,
    gcAvailable,
    iterations,
    checkpoints,
    slopeKiBPerIter: slopeKiB,
    r2: round(regression.r2),
    netHeapGrowthMiB,
    verdict,
  };
}

// --- Fixtures ----------------------------------------------------------------
const toolArgsFixture = {
  command: 'rg --json TODO src',
  paths: Array.from({ length: 10 }, (_v, index) => `src/file-${index}.ts`),
  options: { limit: 100, glob: '**/*.ts' },
};
const toolArtifact = {
  schemaVersion: 1,
  type: 'tool',
  ref: 'lilka/leak-probe',
  name: 'leakProbe',
  runtimeName: 'leakProbe',
  description: 'digest probe',
  version: '1.0.0',
  executor: { type: 'http', method: 'GET', url: 'https://api.example.com/x' },
};

// --- Profiles ----------------------------------------------------------------
const profiles = [];

// Pure-function allocation churn (should be flat post-GC).
profiles.push(await profile('pure/summarizeToolArgs', () => summarizeToolArgs(toolArgsFixture)));
profiles.push(await profile('pure/customToolDigest', () => customToolDigest(toolArtifact)));

// App bootstrap/teardown cycles — fewer iterations, this is expensive.
if (!args.has('skip-app')) {
  const appCycles = args.number('app-cycles', 15)!;
  const appCheckpoints = [];
  const gcAvailable = forceGc();
  const base = memorySnapshot();
  appCheckpoints.push({ iteration: 0, heapUsedMiB: round(base.heapUsedMiB), rssMiB: round(base.rssMiB) });
  for (let index = 1; index <= appCycles; index += 1) {
    const macro = await bootMacroApp(defaultModules());
    await shutdownMacroApp(macro);
    forceGc();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const snapshot = memorySnapshot();
    appCheckpoints.push({ iteration: index, heapUsedMiB: round(snapshot.heapUsedMiB), rssMiB: round(snapshot.rssMiB) });
  }
  const xs = appCheckpoints.map((point) => point.iteration);
  const heapRegression = linearRegression(
    xs,
    appCheckpoints.map((point) => point.heapUsedMiB),
  );
  const rssRegression = linearRegression(
    xs,
    appCheckpoints.map((point) => point.rssMiB),
  );
  profiles.push({
    name: 'app/boot+shutdown cycle',
    gcAvailable,
    iterations: appCycles,
    checkpoints: appCheckpoints,
    slopeKiBPerIter: round(heapRegression.slope * 1024),
    rssSlopeMiBPerCycle: round(rssRegression.slope),
    r2: round(heapRegression.r2),
    netHeapGrowthMiB: round((appCheckpoints.at(-1)?.heapUsedMiB ?? 0) - (appCheckpoints[0]?.heapUsedMiB ?? 0)),
    verdict: !gcAvailable ? 'inconclusive' : heapRegression.slope * 1024 > 64 && heapRegression.r2 > 0.8 ? 'suspected-leak' : 'ok',
  });
}

const report = {
  suite: 'Memory-leak detection',
  kind: 'memory-leak',
  startedAt: new Date().toISOString(),
  environment: environmentInfo(),
  config: { iterations, checkpointEvery, leakThresholdKiBPerIter },
  gcAvailable: forceGc(),
  profiles,
};

process.stdout.write('\n=== Memory-leak detection ===\n');
for (const item of profiles) {
  process.stdout.write(
    `  ${item.name.padEnd(36)} slope=${item.slopeKiBPerIter}KiB/iter r²=${item.r2} netΔ=${item.netHeapGrowthMiB}MiB → ${item.verdict}${item.gcAvailable ? '' : ' (gc unavailable)'}\n`,
  );
}

const markdown = [
  '## Memory-leak detection',
  '',
  `- Runtime: ${report.environment.runtime} · GC exposed: ${report.gcAvailable ? 'yes' : 'no (run with bun --smol or node --expose-gc)'}`,
  `- iterations/op: ${iterations} · checkpoint every ${checkpointEvery} · threshold ${leakThresholdKiBPerIter} KiB/iter`,
  '',
  '| operation | slope KiB/iter | r² | net heapΔ MiB | verdict |',
  '| --- | --- | --- | --- | --- |',
  ...profiles.map((item) => `| ${item.name} | ${item.slopeKiBPerIter} | ${item.r2} | ${item.netHeapGrowthMiB} | ${item.verdict} |`),
  '',
].join('\n');

if (!args.has('no-report')) {
  writeJsonReport(report, 'memory-leak');
  writeMarkdownReport(markdown, 'memory-leak');
}

if (args.has('fail-on-leak') && profiles.some((item) => item.verdict === 'suspected-leak')) {
  process.exitCode = 1;
}

setTimeout(() => process.exit(process.exitCode ?? 0), 250).unref();
