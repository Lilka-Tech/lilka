// Deterministic eval suite.
//
// Scores real Lilka functions against committed golden datasets. Because these
// targets are pure and deterministic, the bar is exact: a drop below the
// threshold is a genuine behavior change, not model noise. This is the safety
// net that lets you refactor the quality gate / branch sanitizer / redactor
// with confidence.
//
// Run: bun test/performance/eval/deterministic.eval.ts
//      bun test/performance/eval/deterministic.eval.ts --fail-under=1.0

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseArgs } from '../lib/args.mjs';
import { environmentInfo } from '../lib/bench-runner.mjs';
import { passed, scoreClassification, scoreSafety, scoreTransform } from '../lib/eval-runner.mjs';
import { writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';

import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { sanitizeGitBranchName, suggestBranchNameFromTitle } from '@/server/shared/helpers/git-branch.helper';
import { redactSecrets } from '@/server/shared/helpers/log-redaction.helper';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs();
const failUnder = args.number('fail-under', 1.0)!;

function loadDataset(name: string) {
  return JSON.parse(readFileSync(path.join(here, 'datasets', name), 'utf8'));
}

const evals: Array<{ name: string; score: any; threshold: number }> = [];

// --- 1. Quality gate classification -----------------------------------------
{
  const dataset = loadDataset('quality-gate.golden.json');
  const evaluator = new QualityGateEvaluator();
  const rows = dataset.cases.map((testCase: any) => ({
    id: testCase.id,
    input: testCase.input,
    expected: testCase.expected,
    predicted: evaluator.evaluate(testCase.input).passed ? 'passed' : 'failed',
  }));
  evals.push({ name: 'quality-gate/verdict', score: scoreClassification(rows), threshold: failUnder });
}

// --- 2. Git branch transforms ------------------------------------------------
{
  const dataset = loadDataset('git-branch.golden.json');
  const sanitizeRows = dataset.sanitize.map((testCase: any) => ({
    id: testCase.id,
    input: testCase.input,
    expected: testCase.expected,
    predicted: sanitizeGitBranchName(testCase.input),
  }));
  evals.push({ name: 'git-branch/sanitize', score: scoreTransform(sanitizeRows), threshold: failUnder });

  const suggestRows = dataset.suggest.map((testCase: any) => ({
    id: testCase.id,
    input: testCase.input,
    expected: testCase.expected,
    predicted: suggestBranchNameFromTitle(testCase.input),
  }));
  evals.push({ name: 'git-branch/suggest', score: scoreTransform(suggestRows), threshold: failUnder });
}

// --- 3. Redaction safety -----------------------------------------------------
{
  const dataset = loadDataset('redaction.golden.json');
  const rows = dataset.cases
    .filter((testCase: any) => testCase.covered)
    .map((testCase: any) => ({ id: testCase.id, input: testCase.secret, output: redactSecrets(testCase.input) }));
  // Predicate: the raw secret must not survive in the redacted output.
  const score = scoreSafety(
    rows,
    (output, secret) => secret == null || !String(output).includes(String(secret)),
    'no-raw-secret-in-output',
  );
  evals.push({ name: 'redaction/no-secret-leak', score, threshold: failUnder });
}

// --- Report ------------------------------------------------------------------
const results = evals.map((item) => {
  const primary =
    item.score.shape === 'classification'
      ? item.score.accuracy
      : item.score.shape === 'transform'
        ? item.score.exactMatchRate
        : item.score.safeRate;
  return { name: item.name, shape: item.score.shape, primaryMetric: primary, passed: passed(item.score, item.threshold), score: item.score };
});

const report = {
  suite: 'Deterministic evals',
  kind: 'eval',
  startedAt: new Date().toISOString(),
  environment: environmentInfo(),
  failUnder,
  results,
};

process.stdout.write('\n=== Deterministic evals ===\n');
for (const result of results) {
  const status = result.passed ? 'PASS' : 'FAIL';
  process.stdout.write(`  [${status}] ${result.name.padEnd(28)} ${result.shape.padEnd(14)} metric=${result.primaryMetric}\n`);
  const mismatches = result.score.mismatches ?? result.score.violations ?? [];
  for (const mismatch of mismatches.slice(0, 5)) {
    process.stdout.write(`         ✗ ${JSON.stringify(mismatch)}\n`);
  }
}

const markdown = [
  '## Deterministic evals',
  '',
  `- Runtime: ${report.environment.runtime} · fail-under: ${failUnder}`,
  '',
  '| eval | shape | metric | verdict |',
  '| --- | --- | --- | --- |',
  ...results.map((result) => `| ${result.name} | ${result.shape} | ${result.primaryMetric} | ${result.passed ? '✅ pass' : '❌ fail'} |`),
  '',
].join('\n');

if (!args.has('no-report')) {
  writeJsonReport(report, 'eval-deterministic');
  writeMarkdownReport(markdown, 'eval-deterministic');
}

if (results.some((result) => !result.passed)) {
  process.exitCode = 1;
}

setTimeout(() => process.exit(process.exitCode ?? 0), 100).unref();
