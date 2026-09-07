// Microbenchmark suite — schema validation (Zod).
//
// Every tool resolution, marketplace import and harness reconciliation validates
// artifacts through Zod. Schema parsing is a real per-operation CPU cost that
// scales with payload size and refinement complexity. Isolating it here lets us
// see whether a schema change (new refinement, deeper nesting) regresses the
// validation path before it shows up in end-to-end latency.
//
// Run: bun test/performance/micro/schema-validation.bench.mjs

import { parseArgs } from '../lib/args.mjs';
import { compareToBaseline, comparisonToMarkdown, loadBaseline, saveBaseline } from '../lib/baseline.mjs';
import { runSuite } from '../lib/bench-runner.mjs';
import { microbenchToMarkdown, printSuiteSummary, writeJsonReport, writeMarkdownReport } from '../lib/reporters.mjs';

import { ToolArtifactV1Schema, ToolPackArtifactV1Schema, canonicalToolArtifactValue } from '@/server/shared/schemas/custom-tool.schema';

// A valid ToolArtifactV1 fixture (mirrors the schema's required shape).
function makeToolArtifact(index = 0) {
  return {
    schemaVersion: 1,
    type: 'tool',
    ref: `lilka/http-fetch-${index}`,
    name: `HTTP Fetch ${index}`,
    runtimeName: `httpFetch${index}`,
    description: 'Fetch a URL and return the parsed JSON response for downstream steps.',
    version: '1.2.3',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, verbose: { type: 'boolean' } } },
    outputSchema: { type: 'object', properties: { data: { type: 'object' } } },
    executor: {
      type: 'http',
      method: 'GET',
      url: 'https://api.example.com/v1/data',
      headers: { accept: 'application/json' },
      query: { format: 'json' },
      responseType: 'json',
      allowRedirects: false,
    },
    permissions: {
      network: { hosts: ['api.example.com'], protocols: ['https'], methods: ['GET'], allowRedirects: false, allowPrivate: false },
      filesystem: 'none',
      subprocess: false,
      secrets: ['API_TOKEN'],
      limits: { timeoutMs: 30_000, memoryMiB: 256, maxInputBytes: 1_048_576, maxOutputBytes: 1_048_576, maxConcurrency: 1 },
    },
    publisher: 'lilka',
    source: { type: 'local' },
  };
}

const singleArtifact = makeToolArtifact();
const packArtifact = {
  schemaVersion: 1,
  type: 'toolPack',
  ref: 'lilka/http-suite',
  name: 'HTTP Suite',
  description: 'A pack of HTTP tools.',
  version: '2.0.0',
  tools: Array.from({ length: 12 }, (_value, index) => makeToolArtifact(index)),
  publisher: 'lilka',
};

// Validate fixture intent before timing; schema drift must fail the suite.
ToolArtifactV1Schema.parse(singleArtifact);
ToolPackArtifactV1Schema.parse(packArtifact);
if (ToolArtifactV1Schema.safeParse({ ...singleArtifact, executor: { type: 'http' } }).success) throw new Error('Invalid fixture unexpectedly accepted');

const cases = [
  {
    name: 'zod/ToolArtifactV1.safeParse(valid)',
    fn: () => ToolArtifactV1Schema.safeParse(singleArtifact),
    options: { warmupIterations: 100 },
  },
  {
    name: 'zod/ToolArtifactV1.safeParse(invalid)',
    fn: () => ToolArtifactV1Schema.safeParse({ ...singleArtifact, version: 'not-semver', executor: { type: 'http' } }),
    options: { warmupIterations: 100 },
  },
  {
    name: 'zod/ToolPackArtifactV1.safeParse(12 tools)',
    fn: () => ToolPackArtifactV1Schema.safeParse(packArtifact),
    options: { warmupIterations: 50 },
  },
  {
    name: 'canonicalToolArtifactValue(deep-sort)',
    fn: () => canonicalToolArtifactValue(packArtifact),
  },
];

const args = parseArgs();
const suiteLabel = 'micro-schema-validation';

const report = await runSuite('Microbenchmarks — schema validation (Zod)', cases, {
  iterations: args.number('iterations', 2000),
  warmupIterations: args.number('warmup', 100),
  collectPerOp: true,
});

printSuiteSummary(report);

const markdown = microbenchToMarkdown(report);
const baseline = loadBaseline(suiteLabel);
const comparison = compareToBaseline(report, baseline, { tolerancePercent: args.number('tolerance', 15) });

if (args.has('update-baseline')) {
  const savedTo = saveBaseline(report, suiteLabel);
  process.stdout.write(`\n[schema-bench] baseline updated: ${savedTo}\n`);
}
if (!args.has('no-report')) {
  writeJsonReport(report, suiteLabel);
  writeMarkdownReport(`${markdown}\n${comparisonToMarkdown(comparison)}`, suiteLabel);
}

process.stdout.write(`\n${comparisonToMarkdown(comparison)}`);
if ((comparison.inconclusive || comparison.regressions.length > 0) && args.has('fail-on-regression')) {
  process.exitCode = 1;
}
