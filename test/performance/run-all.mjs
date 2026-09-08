// Performance harness orchestrator.
//
// Runs the harness suites in a safe order, each as its own bounded child process
// (via test/scripts/run-bounded-command.mjs) so a runaway suite is terminated by
// the repo watchdog instead of hanging the whole run. Aggregates exit codes and
// prints a final roll-up.
//
// Usage:
//   bun test/performance/run-all.mjs                 # cheap suites (micro + eval)
//   bun test/performance/run-all.mjs --with-macro    # + macro bootstrap/throughput
//   bun test/performance/run-all.mjs --with-load     # + load sweep
//   bun test/performance/run-all.mjs --with-memory   # + leak detection
//   bun test/performance/run-all.mjs --all           # everything except live-LLM
//   bun test/performance/run-all.mjs --fail-on-regression --fail-on-leak
//
// Every heavy suite is wrapped by the watchdog; tune limits with
// LILKA_TEST_TIMEOUT_MS / LILKA_TEST_MAX_RSS_MIB / LILKA_TEST_MAX_PROCESSES.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseArgs } from './lib/args.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const boundedRunner = path.join(repoRoot, 'test', 'scripts', 'run-bounded-command.mjs');
const args = parseArgs();
const all = args.has('all');

const passthrough = [];
if (args.has('fail-on-regression')) passthrough.push('--fail-on-regression');
if (args.has('fail-on-leak')) passthrough.push('--fail-on-leak');
if (args.has('update-baseline')) passthrough.push('--update-baseline');

/** @type {Array<{ name: string, file: string, enabled: boolean, heavy: boolean }>} */
const suites = [
  { name: 'micro/pure-functions', file: 'micro/pure-functions.bench.mjs', enabled: true, heavy: false },
  { name: 'micro/schema-validation', file: 'micro/schema-validation.bench.mjs', enabled: true, heavy: false },
  { name: 'micro/git-parsing', file: 'micro/git-parsing.bench.ts', enabled: true, heavy: false },
  { name: 'micro/project-snapshot', file: 'micro/project-snapshot.bench.ts', enabled: true, heavy: false },
  { name: 'eval/deterministic', file: 'eval/deterministic.eval.ts', enabled: true, heavy: false },
  { name: 'client/render', file: 'client/render.bench.tsx', enabled: all || args.has('with-client'), heavy: false },
  { name: 'macro/server', file: 'macro/server-macro.bench.ts', enabled: all || args.has('with-macro'), heavy: true },
  { name: 'macro/trpc-procedure', file: 'macro/trpc-procedure.bench.ts', enabled: all || args.has('with-macro'), heavy: true },
  { name: 'load/concurrency', file: 'load/concurrency.bench.ts', enabled: all || args.has('with-load'), heavy: true },
  { name: 'memory/leak-detection', file: 'memory/leak-detection.ts', enabled: all || args.has('with-memory'), heavy: true },
];

const outcomes = [];
for (const suite of suites) {
  if (!suite.enabled) continue;
  process.stdout.write(`\n──────── running ${suite.name} ────────\n`);
  const target = path.join(here, suite.file);
  const command = [process.execPath, boundedRunner, process.execPath, target, ...passthrough];
  const [bin, ...rest] = command;
  const result = spawnSync(bin, rest, { cwd: repoRoot, stdio: 'inherit', env: process.env });
  outcomes.push({ suite: suite.name, status: result.status ?? 1 });
}

process.stdout.write('\n════════ harness roll-up ════════\n');
let failed = 0;
for (const outcome of outcomes) {
  const label = outcome.status === 0 ? 'ok' : `exit ${outcome.status}`;
  if (outcome.status !== 0) failed += 1;
  process.stdout.write(`  ${outcome.suite.padEnd(28)} ${label}\n`);
}
process.stdout.write(`\n${outcomes.length - failed}/${outcomes.length} suites ok\n`);
process.exitCode = failed > 0 ? 1 : 0;
