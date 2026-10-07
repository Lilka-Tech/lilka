import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { gradeMemoryEngineFixture } from '@/server/lilka/improvements/domain/services/memory-engine-acceptance-grader';
import { MEMORY_ENGINE_FIXTURE_VERSION, MEMORY_ENGINE_FIXTURES } from '@/server/lilka/improvements/domain/services/memory-engine-evaluation-fixtures';
import { parseOperationalEnvelope } from '@/server/lilka/improvements/domain/services/memory-engine-isolated-evaluator.service';
import { MemoryCandidateInputSchema } from '@/server/lilka/memories/domain/memory-candidate.types';
import { MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';

const input = resolve(process.argv[2] ?? 'temp/memory-engine-acp-auto-validation-confirmed.json');
const output = resolve(process.argv[3] ?? 'temp/memory-engine-acp-auto-validation-regraded.json');
if (input === output) throw new Error('Preserve the original report');
const originalText = readFileSync(input, 'utf8');
const original = z
  .object({
    diagnosticOnly: z.literal(true),
    activation: z.literal(false),
    results: z.array(
      z
        .object({
          scope: z.enum(['user', 'project']),
          passed: z.boolean(),
          fixtureVersion: z.literal(MEMORY_ENGINE_FIXTURE_VERSION),
          engineDocument: MemoryEngineDocumentSchema,
          rawOutputs: z.array(z.object({ stage: z.string(), text: z.string() })),
          retrievalCases: z.array(z.object({ passed: z.boolean() }).passthrough()),
        })
        .passthrough(),
    ),
  })
  .passthrough()
  .parse(JSON.parse(originalText));
const envelope = z.object({ results: z.array(z.object({ fixtureId: z.string(), candidates: z.array(MemoryCandidateInputSchema) })) });
const results = original.results.map((result) => {
  const operational = result.rawOutputs.filter((o) => o.stage === 'operational');
  if (operational.length !== 1) throw new Error('One operational publication required');
  const rows = envelope.parse(parseOperationalEnvelope(operational[0].text)).results;
  const fixtures = MEMORY_ENGINE_FIXTURES.filter((f) => f.scope === result.scope);
  const cases = fixtures.map((f) => gradeMemoryEngineFixture(result.engineDocument, f, rows));
  const knownRows = rows.length === fixtures.length && rows.every((row) => fixtures.some((f) => f.id === row.fixtureId));
  return {
    ...result,
    originalPassed: result.passed,
    cases,
    knownRows,
    passed: knownRows && cases.every((c) => c.passed) && result.retrievalCases.every((c) => c.passed),
  };
});
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  JSON.stringify(
    {
      ...original,
      regraded: true,
      originalReport: input,
      originalReportDigest: createHash('sha256').update(originalText).digest('hex'),
      graderDigest: createHash('sha256')
        .update(readFileSync('src/server/lilka/improvements/domain/services/memory-engine-acceptance-grader.ts'))
        .update(readFileSync('src/server/lilka/improvements/domain/services/memory-engine-fact-grader.ts'))
        .digest('hex'),
      results,
    },
    null,
    2,
  ) + '\n',
);
console.log(JSON.stringify(results.map((r) => ({ scope: r.scope, originalPassed: r.originalPassed, passed: r.passed, cases: r.cases.length }))));
if (results.some((r) => !r.passed)) process.exitCode = 1;
