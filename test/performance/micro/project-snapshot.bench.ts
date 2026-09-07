// Microbenchmark suite — project-snapshot (schema v8) serialization & validation.
//
// The project snapshot is the package format synced to the harness and to the
// cloud. On every build/apply/migrate it is redacted, byte-measured, JSON
// (de)serialized and Zod-validated (ProjectSnapshotSchema runs a preprocess that
// redacts + migrates, then validates a large object graph). These steps are
// pure CPU + allocation and scale with snapshot size, so they are a prime target
// for spotting O(n) cliffs before they hit sync latency.
//
// Run: bun test/performance/micro/project-snapshot.bench.ts

import { parseArgs } from '../lib/args.mjs';
import { compareToBaseline, comparisonToMarkdown, loadBaseline, saveBaseline } from '../lib/baseline.mjs';
import { runSuite } from '../lib/bench-runner.mjs';
import { microbenchToMarkdown, printSuiteSummary, writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';
import { makeProjectSnapshot, SNAPSHOT_PRESETS } from '../fixtures/project-snapshot';

import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import {
  projectSnapshotByteLength,
  redactProjectSnapshotValue,
} from '@/server/shared/helpers/project-snapshot-security.helper';

const args = parseArgs();
const suiteLabel = 'micro-project-snapshot';

// Build fixtures once (generation not part of the measured work).
const snapshots = {
  small: makeProjectSnapshot(SNAPSHOT_PRESETS.small),
  medium: makeProjectSnapshot(SNAPSHOT_PRESETS.medium),
  large: makeProjectSnapshot(SNAPSHOT_PRESETS.large),
};
const largeJson = JSON.stringify(snapshots.large);

// Report the fixture sizes so results are interpretable.
const sizes = {
  smallBytes: projectSnapshotByteLength(snapshots.small),
  mediumBytes: projectSnapshotByteLength(snapshots.medium),
  largeBytes: projectSnapshotByteLength(snapshots.large),
};
process.stdout.write(
  `\n[snapshot-bench] fixture sizes: small=${(sizes.smallBytes / 1024).toFixed(0)}KiB medium=${(sizes.mediumBytes / 1024).toFixed(0)}KiB large=${(sizes.largeBytes / 1024).toFixed(0)}KiB\n`,
);

const cases = [
  { name: 'byteLength/medium (TextEncoder+JSON)', fn: () => projectSnapshotByteLength(snapshots.medium) },
  { name: 'byteLength/large (TextEncoder+JSON)', fn: () => projectSnapshotByteLength(snapshots.large), options: { iterations: 500 } },
  { name: 'JSON.stringify/large', fn: () => JSON.stringify(snapshots.large), options: { iterations: 500 } },
  { name: 'JSON.parse/large', fn: () => JSON.parse(largeJson), options: { iterations: 500 } },
  { name: 'redact/medium', fn: () => redactProjectSnapshotValue(snapshots.medium), options: { iterations: 500 } },
  { name: 'redact/large', fn: () => redactProjectSnapshotValue(snapshots.large), options: { warmupIterations: 20, iterations: 200 } },
  {
    name: 'ProjectSnapshotSchema.parse/medium (preprocess+validate)',
    fn: () => ProjectSnapshotSchema.parse(structuredClone(snapshots.medium)),
    options: { warmupIterations: 20, iterations: 300 },
  },
  {
    name: 'ProjectSnapshotSchema.parse/large (preprocess+validate)',
    fn: () => ProjectSnapshotSchema.parse(structuredClone(snapshots.large)),
    options: { warmupIterations: 10, iterations: 100 },
  },
  {
    name: 'roundtrip/large (stringify+parse+validate)',
    fn: () => ProjectSnapshotSchema.parse(JSON.parse(JSON.stringify(snapshots.large))),
    options: { warmupIterations: 10, iterations: 100 },
  },
];

const report = await runSuite('Microbenchmarks — project-snapshot v8', cases, { collectPerOp: true });
report.fixtureBytes = sizes;

printSuiteSummary(report);

const markdown = [
  microbenchToMarkdown(report),
  '',
  `- Fixture sizes: small ${(sizes.smallBytes / 1024).toFixed(0)}KiB · medium ${(sizes.mediumBytes / 1024).toFixed(0)}KiB · large ${(sizes.largeBytes / 1024).toFixed(0)}KiB`,
  '',
].join('\n');

const baseline = loadBaseline(suiteLabel);
const comparison = compareToBaseline(report, baseline, { tolerancePercent: args.number('tolerance', 15) });

if (args.has('update-baseline')) {
  const savedTo = saveBaseline(report, suiteLabel);
  process.stdout.write(`\n[snapshot-bench] baseline updated: ${savedTo}\n`);
}
if (!args.has('no-report')) {
  writeJsonReport(report, suiteLabel);
  writeMarkdownReport(`${markdown}\n${comparisonToMarkdown(comparison)}`, suiteLabel);
}

process.stdout.write(`\n${comparisonToMarkdown(comparison)}`);
if ((comparison.inconclusive || comparison.regressions.length > 0) && args.has('fail-on-regression')) {
  process.exitCode = 1;
}
