import { expect, it } from 'bun:test';
import { buildManifest } from '../../scripts/generate-test-manifest.mjs';
import { collectTestFiles } from '../../scripts/lib/test-scan.mjs';
import { includeTestBatch } from '../../scripts/lib/test-tiers.mjs';

it('includes HTTP and persisted runtime strategy regressions in isolated default-suite batches', () => {
  const files = collectTestFiles();
  const expected = [
    'test/integration/server/lilka/cognitive-runtime/jev-http.integration.test.ts',
    'test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts',
    'test/unit/server/lilka/modules/messages/outbound/mappers/ai-stream-cognitive-choice.test.ts',
  ];
  const manifest = buildManifest(files);
  for (const file of expected) {
    expect(files).toContain(file);
    const batch = manifest.batches.find((entry) => entry.files.includes(file));
    expect(batch?.mode).toBe('file');
    expect(batch?.files).toEqual([file]);
  }
  expect(files.some((file) => file.endsWith('/execution-strategies.e2e.test.ts'))).toBe(false);
});

it('retains every default batch and excludes only explicitly requested benchmark, media or PostgreSQL work', () => {
  const benchmark = { tier: 'sqlite', files: ['test/unit/server/lilka/modules/cognitive-runtime/benchmark/cognitive-runtime-benchmark.test.ts'] };
  const runtime = { tier: 'e2e', files: ['test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts'] };
  const postgres = { tier: 'postgres', files: ['test/integration/server/cloud/postgres-runner.integration.test.ts'] };
  const media = { tier: 'sqlite', files: ['test/media.test.ts'] };
  const batches = [benchmark, runtime, postgres, media];
  expect(batches.filter((batch) => includeTestBatch(batch))).toEqual(batches);
  expect(batches.filter((batch) => includeTestBatch(batch, { excludeBenchmark: true }))).toEqual([runtime, postgres, media]);
  expect(batches.filter((batch) => includeTestBatch(batch, { excludePostgres: true }))).toEqual([benchmark, runtime, media]);
  expect(batches.filter((batch) => includeTestBatch(batch, { excludeMedia: true, mediaTests: new Set(media.files) }))).toEqual([benchmark, runtime, postgres]);
});
