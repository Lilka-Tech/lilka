// Benchmark runner for the Lilka performance harness.
//
// A single, dependency-free micro/throughput runner with:
//   * warmup iterations (excluded from stats) to let the JIT settle
//   * time-boxed or fixed-iteration measurement
//   * per-op latency stats (percentiles, stddev, CoV) via lib/stats
//   * CPU attribution (user/system) and heap delta via lib/resource-sampler
//   * ops/sec throughput
//
// It measures whatever the `fn` does. Keep `fn` free of I/O for CPU
// microbenchmarks; allow async for macro/throughput style measurements.

import os from 'node:os';
import { CpuMeter, forceGc, memorySnapshot, nowMs } from './resource-sampler.mjs';
import { round, summarize } from './stats.mjs';

/**
 * @typedef {Object} BenchOptions
 * @property {number} [warmupIterations]  Iterations run before measuring.
 * @property {number} [iterations]        Fixed number of measured iterations.
 * @property {number} [durationMs]        If set, run until this wall-time budget is hit (overrides iterations for the measure phase minimum).
 * @property {number} [maxIterations]     Safety cap when durationMs is used.
 * @property {boolean} [collectPerOp]     Record every per-op duration (memory heavier, needed for percentiles).
 * @property {boolean} [gcBetweenPhases]  Force GC before measuring (if runtime allows).
 */

/**
 * Run a single benchmark case.
 * @param {string} name
 * @param {() => unknown | Promise<unknown>} fn
 * @param {BenchOptions} [options]
 */
export async function runBenchmark(name, fn, options = {}) {
  const warmupIterations = options.warmupIterations ?? 100;
  const collectPerOp = options.collectPerOp ?? true;
  const gcBetweenPhases = options.gcBetweenPhases ?? true;
  const useDuration = typeof options.durationMs === 'number';
  const iterations = options.iterations ?? 1000;
  const maxIterations = options.maxIterations ?? 5_000_000;

  for (const [label, value] of Object.entries({ iterations, maxIterations })) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${label} must be a positive integer`);
  }
  if (!Number.isSafeInteger(warmupIterations) || warmupIterations < 0) throw new Error('Invalid warmupIterations');
  if (useDuration && (!Number.isFinite(options.durationMs) || options.durationMs <= 0)) throw new Error('Invalid durationMs');

  // Warmup — results discarded.
  for (let index = 0; index < warmupIterations; index += 1) {
    await fn();
  }

  const gcApplied = gcBetweenPhases ? forceGc() : false;
  const memBefore = memorySnapshot();
  const cpu = new CpuMeter().start();

  /** @type {number[]} */
  const durations = collectPerOp ? [] : [];
  let opCount = 0;
  const measureStart = nowMs();
  const deadline = useDuration ? measureStart + options.durationMs : Infinity;

  if (useDuration) {
    while (nowMs() < deadline && opCount < maxIterations) {
      const opStart = nowMs();
      await fn();
      if (collectPerOp) durations.push(nowMs() - opStart);
      opCount += 1;
    }
  } else {
    for (let index = 0; index < iterations; index += 1) {
      const opStart = nowMs();
      await fn();
      if (collectPerOp) durations.push(nowMs() - opStart);
      opCount += 1;
    }
  }

  const totalWallMs = nowMs() - measureStart;
  const cpuReading = cpu.read();
  const memAfter = memorySnapshot();

  const latency = collectPerOp ? summarize(durations) : null;
  const opsPerSecond = totalWallMs > 0 ? (opCount / totalWallMs) * 1000 : 0;

  return {
    name,
    iterations: opCount,
    warmupIterations,
    totalWallMs: round(totalWallMs),
    opsPerSecond: round(opsPerSecond),
    nsPerOp: round((totalWallMs * 1e6) / Math.max(1, opCount)),
    latencyMs: latency,
    cpu: {
      userMs: round(cpuReading.userMs),
      systemMs: round(cpuReading.systemMs),
      cpuPercent: round(cpuReading.cpuPercent),
    },
    memory: {
      gcApplied,
      heapUsedDeltaMiB: round(memAfter.heapUsedMiB - memBefore.heapUsedMiB),
      rssDeltaMiB: round(memAfter.rssMiB - memBefore.rssMiB),
    },
  };
}

/**
 * Run a suite of named cases sequentially and collect their results.
 * @param {string} suiteName
 * @param {Array<{ name: string, fn: () => unknown | Promise<unknown>, options?: BenchOptions }>} cases
 * @param {BenchOptions} [defaults]
 */
export async function runSuite(suiteName, cases, defaults = {}) {
  const results = [];
  for (const testCase of cases) {
    const result = await runBenchmark(testCase.name, testCase.fn, { ...defaults, ...testCase.options });
    results.push(result);
  }
  return {
    suite: suiteName,
    kind: 'microbenchmark',
    startedAt: new Date().toISOString(),
    environment: environmentInfo(),
    results,
  };
}

/** Capture the runtime/host context so results are interpretable later. */
export function environmentInfo() {
  return {
    runtime: typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`,
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model ?? 'unknown',
    totalMemMiB: Math.round(os.totalmem() / (1024 * 1024)),
    nodeEnv: process.env.NODE_ENV ?? null,
  };
}
