// Macrobenchmark suite — server bootstrap + wired-stack throughput.
//
// Measures the assembled Lilka backend (NestJS + Fastify + TypeORM sqlite),
// end-to-end but fully local:
//   1. Cold bootstrap latency distribution (module compile + init + listen).
//   2. HTTP round-trip latency/throughput against a real route via fetch().
//   3. Use-case throughput against the domain + persistence layer (create/query
//      providers) — the closest deterministic proxy for real API work without
//      hitting any model provider.
//
// Run:
//   bun test/performance/macro/server-macro.bench.ts
//   bun test/performance/macro/server-macro.bench.ts --http-iterations=500 --boots=5
//
// Guard long runs with the repo watchdog:
//   bun run test:bounded -- bun test/performance/macro/server-macro.bench.ts

import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { parseArgs } from '../lib/args.mjs';
import { compareToBaseline, comparisonToMarkdown, loadBaseline, saveBaseline } from '../lib/baseline.mjs';
import { environmentInfo, runBenchmark } from '../lib/bench-runner.mjs';
import { microbenchToMarkdown, printSuiteSummary, writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';
import { round, summarize } from '../lib/stats.mjs';
import { bootMacroApp, defaultModules, type MacroApp, shutdownMacroApp } from './macro-harness';

const args = parseArgs();
const suiteLabel = 'macro-server';
const boots = args.number('boots', 3)!;
const httpIterations = args.number('http-iterations', 300)!;
const useCaseIterations = args.number('usecase-iterations', 300)!;

// --- 1. Bootstrap latency distribution --------------------------------------
const bootstrapDurations: number[] = [];
const bootstrapRssDeltas: number[] = [];
let macro: MacroApp | null = null;
for (let index = 0; index < boots; index += 1) {
  const booted = await bootMacroApp(defaultModules());
  bootstrapDurations.push(booted.bootstrapMs);
  bootstrapRssDeltas.push(booted.bootstrapMemoryMiB.rssDelta);
  // Keep the last app alive for the throughput phases; close the rest.
  if (index < boots - 1) await shutdownMacroApp(booted);
  else macro = booted;
}

if (!macro) throw new Error('macro app failed to boot');

// --- 2. HTTP round-trip against a real route --------------------------------
const healthUrl = `${macro.baseUrl}/health`;
let httpResult: Awaited<ReturnType<typeof runBenchmark>>;
let createResult: Awaited<ReturnType<typeof runBenchmark>>;
let queryResult: Awaited<ReturnType<typeof runBenchmark>>;
try {
  httpResult = await runBenchmark(
    'http/GET /health (fastify+nest round-trip)',
    async () => {
      const response = await fetch(healthUrl);
      await response.text();
      if (!response.ok) throw new Error(`Health returned HTTP ${response.status}`);
    },
    { iterations: httpIterations, warmupIterations: Math.min(50, httpIterations), collectPerOp: true, gcBetweenPhases: false },
  );

  // --- 3. Use-case throughput against domain + sqlite -------------------------
  const createProvider = macro.app.get(CreateProviderUseCase);
  const queryProviders = macro.app.get(QueryProvidersUseCase);
  let providerCounter = 0;

  createResult = await runBenchmark(
    'usecase/CreateProvider (domain+typeorm insert)',
    async () => {
      providerCounter += 1;
      await createProvider.execute({ name: `bench-provider-${providerCounter}`, baseUrl: 'https://api.bench.local/v1' });
    },
    { iterations: useCaseIterations, warmupIterations: 20, collectPerOp: true, gcBetweenPhases: false },
  );

  queryResult = await runBenchmark(
    'usecase/QueryProviders (domain+typeorm select)',
    async () => {
      await queryProviders.execute();
    },
    { iterations: useCaseIterations, warmupIterations: 20, collectPerOp: true, gcBetweenPhases: false },
  );
} finally {
  await shutdownMacroApp(macro);
}

// --- Assemble report ---------------------------------------------------------
const report = {
  suite: 'Macrobenchmarks — server bootstrap + wired stack',
  kind: 'macrobenchmark',
  startedAt: new Date().toISOString(),
  environment: environmentInfo(),
  bootstrap: {
    boots,
    latencyMs: summarize(bootstrapDurations),
    rssDeltaMiB: summarize(bootstrapRssDeltas),
  },
  results: [httpResult, createResult, queryResult],
};

printSuiteSummary(report);
process.stdout.write(
  `\n[macro] bootstrap p50=${report.bootstrap.latencyMs.median}ms p95=${report.bootstrap.latencyMs.p95}ms (n=${boots}), rssΔ median=${report.bootstrap.rssDeltaMiB.median}MiB\n`,
);

const markdown = [
  microbenchToMarkdown(report),
  '',
  '### Bootstrap',
  '',
  `- boots: ${boots}`,
  `- latency: p50 ${report.bootstrap.latencyMs.median}ms · p95 ${report.bootstrap.latencyMs.p95}ms · max ${report.bootstrap.latencyMs.max}ms`,
  `- RSS delta per boot: median ${report.bootstrap.rssDeltaMiB.median}MiB · max ${report.bootstrap.rssDeltaMiB.max}MiB`,
  '',
].join('\n');

const baseline = loadBaseline(suiteLabel);
const comparison = compareToBaseline(report, baseline, { tolerancePercent: args.number('tolerance', 20) });

if (args.has('update-baseline')) {
  const savedTo = saveBaseline(report, suiteLabel);
  process.stdout.write(`\n[macro] baseline updated: ${savedTo}\n`);
}
if (!args.has('no-report')) {
  writeJsonReport(report, suiteLabel);
  writeMarkdownReport(`${markdown}\n${comparisonToMarkdown(comparison)}`, suiteLabel);
}

process.stdout.write(`\n${comparisonToMarkdown(comparison)}`);
if ((comparison.inconclusive || comparison.regressions.length > 0) && args.has('fail-on-regression')) {
  process.exitCode = 1;
}

// Nudge Bun to release the event loop even if a background handle lingers.
setTimeout(() => process.exit(process.exitCode ?? 0), 250).unref();
