// Macrobenchmark suite — tRPC procedure-level throughput.
//
// The client talks to the backend almost entirely through tRPC, not raw HTTP.
// A tRPC call is heavier than the bare `/health` route: it carries input
// serialization, the nestjs-trpc procedure dispatch, Zod input/output validation
// and JSON response encoding. This suite drives real procedures through the
// official @trpc/client (the same path the renderer uses) against the in-memory
// app, so the numbers reflect the actual per-procedure cost — query vs mutation,
// small vs larger payloads.
//
// Untyped client: we intentionally use createTRPCClient without the generated
// AppRouter type so the harness stays decoupled from codegen. Procedure paths
// are validated at runtime against the wired routers (a wrong name throws and
// fails the suite loudly).
//
// Run (guard with the watchdog):
//   bun run test:bounded -- bun test/performance/macro/trpc-procedure.bench.ts

import { createTRPCClient, httpLink } from '@trpc/client';
import { e2eModules } from '../../e2e/lilka/setup';
import { parseArgs } from '../lib/args.mjs';
import { compareToBaseline, comparisonToMarkdown, loadBaseline, saveBaseline } from '../lib/baseline.mjs';
import { environmentInfo, runBenchmark } from '../lib/bench-runner.mjs';
import { microbenchToMarkdown, printSuiteSummary, writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';
import { bootMacroApp, type MacroApp, shutdownMacroApp } from './macro-harness';

const args = parseArgs();
const suiteLabel = 'macro-trpc-procedure';
const queryIterations = args.number('query-iterations', 300)!;
const mutationIterations = args.number('mutation-iterations', 200)!;

// Wire the modules whose routers we exercise.
const macro: MacroApp = await bootMacroApp([e2eModules.providers, e2eModules.models, e2eModules['user-settings']]);

// Real tRPC client over HTTP against the in-memory server (same as e2e).
const trpc: any = createTRPCClient({
  links: [httpLink({ url: `${macro.baseUrl}/trpc` })],
});

// Seed a couple of providers so query procedures return non-trivial payloads.
let seeded = 0;
const results = [];
try {
  for (let index = 0; index < 5; index += 1) {
    await trpc.providerRouter.createProvider.mutate({ name: `trpc-seed-${index}`, baseUrl: 'https://api.seed.local/v1' });
    seeded += 1;
  }

  // Query: list providers (serialize output array + validate).
  results.push(
    await runBenchmark(
      'trpc/providerRouter.queryProviders (query)',
      async () => {
        await trpc.providerRouter.queryProviders.query();
      },
      { iterations: queryIterations, warmupIterations: Math.min(30, queryIterations), collectPerOp: true, gcBetweenPhases: false },
    ),
  );

  // Query: user settings (single-object payload).
  results.push(
    await runBenchmark(
      'trpc/userSettingsRouter.queryUserSettings (query)',
      async () => {
        await trpc.userSettingsRouter.queryUserSettings.query();
      },
      { iterations: queryIterations, warmupIterations: Math.min(30, queryIterations), collectPerOp: true, gcBetweenPhases: false },
    ),
  );

  // Mutation: create provider (input validation + insert + output encode).
  let mutationCounter = 0;
  results.push(
    await runBenchmark(
      'trpc/providerRouter.createProvider (mutation)',
      async () => {
        mutationCounter += 1;
        await trpc.providerRouter.createProvider.mutate({ name: `trpc-bench-${mutationCounter}`, baseUrl: 'https://api.bench.local/v1' });
      },
      { iterations: mutationIterations, warmupIterations: 20, collectPerOp: true, gcBetweenPhases: false },
    ),
  );
} finally {
  await shutdownMacroApp(macro);
}

const report = {
  suite: 'Macrobenchmarks — tRPC procedures',
  kind: 'macrobenchmark',
  startedAt: new Date().toISOString(),
  environment: environmentInfo(),
  seededProviders: seeded,
  results,
};

printSuiteSummary(report);

const markdown = microbenchToMarkdown(report);
const baseline = loadBaseline(suiteLabel);
const comparison = compareToBaseline(report, baseline, { tolerancePercent: args.number('tolerance', 20) });

if (args.has('update-baseline')) {
  const savedTo = saveBaseline(report, suiteLabel);
  process.stdout.write(`\n[trpc-bench] baseline updated: ${savedTo}\n`);
}
if (!args.has('no-report')) {
  writeJsonReport(report, suiteLabel);
  writeMarkdownReport(`${markdown}\n${comparisonToMarkdown(comparison)}`, suiteLabel);
}

process.stdout.write(`\n${comparisonToMarkdown(comparison)}`);
if ((comparison.inconclusive || comparison.regressions.length > 0) && args.has('fail-on-regression')) {
  process.exitCode = 1;
}

setTimeout(() => process.exit(process.exitCode ?? 0), 250).unref();
