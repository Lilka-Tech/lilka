// Load / concurrency suite.
//
// Drives the in-memory Lilka backend (Fastify + Nest + TypeORM sqlite) with a
// fixed-duration, bounded-concurrency request generator and reports the latency
// distribution + achieved throughput per concurrency level. Sweeping concurrency
// reveals the saturation point — where added concurrency stops improving
// throughput and starts inflating tail latency.
//
// This stays fully local: it targets a real HTTP route (`/health`) so it
// exercises routing, the adapter and the JSON serializer without any external
// provider or LLM. It is a controlled load probe, not a production load test.
//
// Run (always guard with the watchdog — this spins the event loop hard):
//   bun run test:bounded -- bun test/performance/load/concurrency.bench.ts
//   bun test/performance/load/concurrency.bench.ts --levels=1,4,16,64 --duration-ms=3000

import { parseArgs } from '../lib/args.mjs';
import { environmentInfo } from '../lib/bench-runner.mjs';
import { writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';
import { CpuMeter, memorySnapshot, nowMs } from '../lib/resource-sampler.mjs';
import { round, summarize } from '../lib/stats.mjs';
import { bootMacroApp, defaultModules, shutdownMacroApp } from '../macro/macro-harness';

const args = parseArgs();
const levels = (args.get('levels', '1,4,16,64') ?? '1,4,16,64')
  .split(',')
  .map((value) => Number.parseInt(value.trim(), 10))
  .filter((value) => Number.isFinite(value) && value > 0);
const durationMs = args.number('duration-ms', 3000)!;
const path = args.get('path', '/health');

if (!levels.length || levels.some((n) => n > 1024) || !Number.isFinite(durationMs) || durationMs <= 0) throw new Error('Invalid load configuration');

const macro = await bootMacroApp(defaultModules());
const targetUrl = `${macro.baseUrl}${path}`;

/**
 * Run one closed-loop load level: `concurrency` workers each fire requests
 * back-to-back for `durationMs`, recording per-request latency.
 * @param {number} concurrency
 */
async function runLevel(concurrency) {
  const latencies = [];
  let errors = 0;
  const cpu = new CpuMeter().start();
  const memBefore = memorySnapshot();
  const startedAt = nowMs();
  const deadline = startedAt + durationMs;

  async function worker() {
    while (nowMs() < deadline) {
      const opStart = nowMs();
      try {
        const response = await fetch(targetUrl, { signal: AbortSignal.timeout(10000) });
        await response.text();
        if (!response.ok) errors += 1;
      } catch {
        errors += 1;
      }
      latencies.push(nowMs() - opStart);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const elapsedMs = nowMs() - startedAt;
  const cpuReading = cpu.read();
  const memAfter = memorySnapshot();
  const throughput = (latencies.length / elapsedMs) * 1000;

  return {
    concurrency,
    requests: latencies.length,
    errors,
    elapsedMs: round(elapsedMs),
    throughputRps: round(throughput),
    latencyMs: summarize(latencies),
    cpuPercent: round(cpuReading.cpuPercent),
    rssDeltaMiB: round(memAfter.rssMiB - memBefore.rssMiB),
  };
}

const levelResults = [];
try {
  for (const concurrency of levels) {
    // Warm the route once at this level before measuring.
    await fetch(targetUrl, { signal: AbortSignal.timeout(10000) })
      .then((r) => r.text())
      .catch(() => undefined);
    levelResults.push(await runLevel(concurrency));
  }
} finally {
  await shutdownMacroApp(macro);
}
if (levelResults.some((level) => level.errors > 0 || level.requests === 0)) process.exitCode = 1;

// Saturation heuristic: the level after which throughput gains fall below 10%
// while p95 latency keeps climbing.
let saturationConcurrency = levels.at(-1) ?? null;
for (let index = 1; index < levelResults.length; index += 1) {
  const previous = levelResults[index - 1];
  const current = levelResults[index];
  const throughputGain = (current.throughputRps - previous.throughputRps) / Math.max(1, previous.throughputRps);
  if (throughputGain < 0.1) {
    saturationConcurrency = previous.concurrency;
    break;
  }
}

const report = {
  suite: 'Load / concurrency sweep',
  kind: 'load',
  startedAt: new Date().toISOString(),
  environment: environmentInfo(),
  config: { levels, durationMs, path },
  saturationConcurrency,
  results: levelResults,
};

process.stdout.write('\n=== Load / concurrency sweep ===\n');
for (const level of levelResults) {
  process.stdout.write(
    `  c=${String(level.concurrency).padStart(4)}  ${String(Math.round(level.throughputRps)).padStart(8)} rps  p50=${level.latencyMs.median}ms p95=${level.latencyMs.p95}ms p99=${level.latencyMs.p99}ms  errors=${level.errors}\n`,
  );
}
process.stdout.write(`  saturation ≈ concurrency ${saturationConcurrency}\n`);

const markdown = [
  '## Load / concurrency sweep',
  '',
  `- Target: \`${path}\` on the in-memory Lilka backend`,
  `- Duration per level: ${durationMs}ms · Runtime: ${report.environment.runtime}`,
  `- Estimated saturation concurrency: **${saturationConcurrency}**`,
  '',
  '| concurrency | throughput rps | p50 ms | p95 ms | p99 ms | max ms | errors | cpu% | rssΔ MiB |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...levelResults.map(
    (level) =>
      `| ${level.concurrency} | ${round(level.throughputRps)} | ${level.latencyMs.median} | ${level.latencyMs.p95} | ${level.latencyMs.p99} | ${level.latencyMs.max} | ${level.errors} | ${level.cpuPercent} | ${level.rssDeltaMiB} |`,
  ),
  '',
].join('\n');

if (!args.has('no-report')) {
  writeJsonReport(report, 'load-concurrency');
  writeMarkdownReport(markdown, 'load-concurrency');
}

setTimeout(() => process.exit(process.exitCode ?? 0), 250).unref();
