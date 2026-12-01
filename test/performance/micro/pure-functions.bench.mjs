// Microbenchmark suite — CPU-bound pure functions.
//
// Targets deterministic, hot, importable functions from src. These run on every
// request/tool-call/git-refresh, so their per-op cost compounds. No I/O, no LLM,
// no DB — pure CPU so results are stable and attributable.
//
// Run:
//   bun test/performance/micro/pure-functions.bench.mjs
//   bun test/performance/micro/pure-functions.bench.mjs --iterations=5000 --update-baseline
//
// Note: imports use the `@/` path alias resolved by tsconfig (Bun honors it).
// If a target's signature drifts, the import fails loudly — that is intentional,
// it keeps the harness honest against the real codebase.

import { prefixGitStatusEntries } from '@/server/lilka/projects/git-status/domain/helpers/git-workspace-status.helper';
import { QualityGateEvaluator } from '@/server/lilka/tasks/domain/services/quality-gate-evaluator.service';
import { customToolDigest } from '@/server/shared/helpers/custom-tool-digest.helper';
import { sanitizeGitBranchName, suggestBranchNameFromTitle } from '@/server/shared/helpers/git-branch.helper';

// --- Targets under test (real Lilka code) ------------------------------------
import { redactSecrets, summarizeCommandWithArgs, summarizeToolArgs } from '@/server/shared/helpers/log-redaction.helper';
import { MimeHelper } from '@/server/shared/helpers/mime.helper';
import { PathHelper } from '@/server/shared/helpers/path.helper';
import { parseArgs } from '../lib/args.mjs';
import { compareToBaseline, comparisonToMarkdown, loadBaseline, saveBaseline } from '../lib/baseline.mjs';
import { runSuite } from '../lib/bench-runner.mjs';
import { microbenchToMarkdown, printSuiteSummary, writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';

// --- Deterministic fixtures --------------------------------------------------
const toolArgsFixture = {
  command: 'rg --json "TODO" src',
  authorization: 'Bearer sk-test-1234567890abcdef',
  paths: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
  options: { limit: 50, includeHidden: false, glob: '**/*.ts' },
  freeform: 'A moderately long free-form string that a tool might receive as an argument to exercise hashing.',
};

const secretHeavyText = [
  'export OPENAI_KEY=sk-proj-abcdef......(truncated for the bench)',
  'GITHUB_TOKEN=ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.signature',
]
  .join('\n')
  .repeat(4);

const branchTitles = [
  'Corrigir bug crítico no checkout (Pix) — timeout',
  'feat: Add SDUI charge action with onSuccess/onError',
  '   ///weird...input\\with:forbidden*chars??? ',
  'HEAD',
  'Refatoração completa do módulo de memória & consolidação',
];

const gitStatusEntries = Array.from({ length: 40 }, (_value, index) => ({
  path: `packages/app/src/features/module-${index}/component-${index}.tsx`,
  status: index % 3 === 0 ? 'modified' : index % 3 === 1 ? 'added' : 'deleted',
  staged: index % 2 === 0,
  originalPath: index % 5 === 0 ? `packages/app/src/old/component-${index}.tsx` : undefined,
}));

const toolArtifact = {
  version: 1,
  ref: 'lilka/http-fetch',
  name: 'httpFetch',
  description: 'Fetch a URL and return JSON.',
  executor: { type: 'http', method: 'GET', url: 'https://api.example.com/v1/data', headers: { accept: 'application/json' } },
  permissions: { network: { hosts: ['api.example.com'], protocols: ['https'], methods: ['GET'] }, filesystem: 'none', subprocess: false },
  inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
  outputSchema: { type: 'object' },
};

const qualityGate = new QualityGateEvaluator();
const qualityGateOutputs = [
  '{ "status": "approved", "feedback": "Looks good." }',
  'review_status: fail\nThe change breaks the build and lacks tests.',
  'Tudo certo, aprovado. Nenhum problema encontrado no diff.',
  'changes_required: please add error handling and a regression test before merging.',
];

const mimeExtensions = ['.ts', '.tsx', '.json', '.png', '.mov', '.docx', '.unknownext', '.md', '.yaml', '.pdf'];

// --- Cases -------------------------------------------------------------------
const cases = [
  {
    name: 'log-redaction/summarizeToolArgs',
    fn: () => summarizeToolArgs(toolArgsFixture),
  },
  {
    name: 'log-redaction/redactSecrets(large)',
    fn: () => redactSecrets(secretHeavyText),
  },
  {
    name: 'log-redaction/summarizeCommandWithArgs',
    fn: () => summarizeCommandWithArgs('git', ['commit', '-m', 'chore: bench', '--no-verify']),
  },
  {
    name: 'git-branch/sanitizeGitBranchName',
    fn: () => {
      for (const title of branchTitles) sanitizeGitBranchName(title);
    },
  },
  {
    name: 'git-branch/suggestBranchNameFromTitle',
    fn: () => {
      for (const title of branchTitles) suggestBranchNameFromTitle(title);
    },
  },
  {
    name: 'git-status/prefixGitStatusEntries(40)',
    fn: () => prefixGitStatusEntries('/workspace/root', '/workspace/root/packages/app', gitStatusEntries),
  },
  {
    name: 'mime/resolve+normalize',
    fn: () => {
      for (const extension of mimeExtensions) {
        MimeHelper.resolve(extension);
        MimeHelper.normalize(`text/${extension.slice(1)}`);
      }
    },
  },
  {
    name: 'path/expandUserHome',
    fn: () => {
      PathHelper.expandUserHome('~/projects/lilka/src');
      PathHelper.expandUserHome('/absolute/path/no/expansion');
    },
  },
  {
    name: 'custom-tool/customToolDigest(sha256+canonical)',
    fn: () => customToolDigest(toolArtifact),
    options: { warmupIterations: 50 },
  },
  {
    name: 'quality-gate/evaluate(mixed)',
    fn: () => {
      for (const output of qualityGateOutputs) qualityGate.evaluate(output);
    },
  },
];

// --- Runner ------------------------------------------------------------------
const args = parseArgs();
const suiteLabel = 'micro-pure-functions';

const report = await runSuite('Microbenchmarks — pure CPU functions', cases, {
  iterations: args.number('iterations', 2000),
  warmupIterations: args.number('warmup', 200),
  collectPerOp: true,
});

printSuiteSummary(report);

const markdown = microbenchToMarkdown(report);
const baseline = loadBaseline(suiteLabel);
const comparison = compareToBaseline(report, baseline, { tolerancePercent: args.number('tolerance', 15) });

if (args.has('update-baseline')) {
  const savedTo = saveBaseline(report, suiteLabel);
  process.stdout.write(`\n[micro] baseline updated: ${savedTo}\n`);
}

if (!args.has('no-report')) {
  const jsonPath = writeJsonReport(report, suiteLabel);
  const mdPath = writeMarkdownReport(`${markdown}\n${comparisonToMarkdown(comparison)}`, suiteLabel);
  process.stdout.write(`\n[micro] reports: ${jsonPath}\n[micro] reports: ${mdPath}\n`);
}

process.stdout.write(`\n${comparisonToMarkdown(comparison)}`);
if ((comparison.inconclusive || comparison.regressions.length > 0) && args.has('fail-on-regression')) {
  process.exitCode = 1;
}
