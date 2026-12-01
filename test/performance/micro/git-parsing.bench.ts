// Microbenchmark suite — git status porcelain parsing at repo scale.
//
// GitStatusPorcelainParser.parse runs on every git-status refresh in the
// workspace. On large or monorepo checkouts the porcelain output can contain
// thousands of entries, and the parser also feeds path-prefixing. This suite
// measures parse throughput across realistic scales and both wire formats, plus
// the combined parse → prefix pipeline that the git-status use-case performs.
//
// Run: bun test/performance/micro/git-parsing.bench.ts

import { prefixGitStatusEntries } from '@/server/lilka/projects/git-status/domain/helpers/git-workspace-status.helper';
import { GitStatusPorcelainParser } from '@/server/lilka/projects/git-status/outbound/helpers/git.helper';
import { lineDelimitedPorcelain, nullTerminatedPorcelain, quotedPathsPorcelain } from '../fixtures/git-porcelain.mjs';
import { parseArgs } from '../lib/args.mjs';
import { compareToBaseline, comparisonToMarkdown, loadBaseline, saveBaseline } from '../lib/baseline.mjs';
import { runSuite } from '../lib/bench-runner.mjs';
import { microbenchToMarkdown, printSuiteSummary, writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';

const args = parseArgs();
const suiteLabel = 'micro-git-parsing';

// Pre-generate fixtures once (generation is not part of the measured work).
const scales = args
  .get('scales', '100,1000,5000')
  .split(',')
  .map((value) => Number.parseInt(value.trim(), 10))
  .filter((value) => Number.isFinite(value) && value > 0);

const fixtures = new Map();
for (const scale of scales) {
  fixtures.set(scale, {
    nul: nullTerminatedPorcelain(scale),
    line: lineDelimitedPorcelain(scale),
  });
}
const quoted = quotedPathsPorcelain(500);
// A representative parsed set for the prefix stage (largest scale, line format).
if (!scales.length) throw new Error('--scales requires at least one positive integer');
const largestScale = scales.at(-1) ?? 1000;
const parsedForPrefix = GitStatusPorcelainParser.parse(fixtures.get(largestScale).line);

const cases = [];
for (const scale of scales) {
  cases.push({
    name: `parse/null-terminated (${scale})`,
    fn: () => GitStatusPorcelainParser.parse(fixtures.get(scale).nul),
    options: { warmupIterations: scale > 1000 ? 20 : 100, iterations: scale > 1000 ? 200 : 1000 },
  });
  cases.push({
    name: `parse/line-delimited (${scale})`,
    fn: () => GitStatusPorcelainParser.parse(fixtures.get(scale).line),
    options: { warmupIterations: scale > 1000 ? 20 : 100, iterations: scale > 1000 ? 200 : 1000 },
  });
}
cases.push({
  name: 'parse/quoted-paths (500)',
  fn: () => GitStatusPorcelainParser.parse(quoted),
});
cases.push({
  name: `pipeline/parse+prefix (${largestScale})`,
  fn: () => {
    const entries = GitStatusPorcelainParser.parse(fixtures.get(largestScale).line);
    prefixGitStatusEntries('/workspace/root', '/workspace/root/packages/pkg-0', entries);
  },
  options: { warmupIterations: 20, iterations: 200 },
});
cases.push({
  name: `prefix-only (${parsedForPrefix.length} entries)`,
  fn: () => prefixGitStatusEntries('/workspace/root', '/workspace/root/packages/pkg-0', parsedForPrefix),
  options: { warmupIterations: 20, iterations: 500 },
});

const report = await runSuite('Microbenchmarks — git porcelain parsing', cases, { collectPerOp: true });

printSuiteSummary(report);

const markdown = microbenchToMarkdown(report);
const baseline = loadBaseline(suiteLabel);
const comparison = compareToBaseline(report, baseline, { tolerancePercent: args.number('tolerance', 15) });

if (args.has('update-baseline')) {
  const savedTo = saveBaseline(report, suiteLabel);
  process.stdout.write(`\n[git-parsing] baseline updated: ${savedTo}\n`);
}
if (!args.has('no-report')) {
  writeJsonReport(report, suiteLabel);
  writeMarkdownReport(`${markdown}\n${comparisonToMarkdown(comparison)}`, suiteLabel);
}

process.stdout.write(`\n${comparisonToMarkdown(comparison)}`);
if ((comparison.inconclusive || comparison.regressions.length > 0) && args.has('fail-on-regression')) {
  process.exitCode = 1;
}
