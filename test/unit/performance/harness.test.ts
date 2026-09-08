import { expect, test } from 'bun:test';
import { compareToBaseline } from '../../performance/lib/baseline.mjs';
import { runBenchmark } from '../../performance/lib/bench-runner.mjs';
import { summarize } from '../../performance/lib/stats.mjs';

test('summarizes large load samples without argument stack overflow', () => {
  expect(summarize(Array.from({ length: 300000 }, (_, i) => i)).max).toBe(299999);
});
test('rejects empty measurements', async () => {
  await expect(runBenchmark('empty', () => {}, { iterations: 0 })).rejects.toThrow();
});
test('missing baseline is inconclusive', () => {
  expect(compareToBaseline({ results: [] }, null).inconclusive).toBe(true);
});
test('different host baselines cannot pass a regression gate', () => {
  const report = {
    environment: { platform: 'darwin', arch: 'arm64', runtime: 'bun 1', cpuModel: 'A' },
    results: [{ name: 'x', opsPerSecond: 1, latencyMs: { covPercent: 0 } }],
  };
  const baseline = { environment: { ...report.environment, cpuModel: 'B' }, cases: { x: { opsPerSecond: 2, covPercent: 0 } } };
  expect(compareToBaseline(report, baseline).inconclusive).toBe(true);
});

test('explicit live evaluation cannot report a false success', () => {
  const enabled = Bun.spawnSync([process.execPath, 'test/performance/eval/live-llm.eval.ts', '--live']);
  expect(enabled.exitCode).toBe(2);
  const disabled = Bun.spawnSync([process.execPath, 'test/performance/eval/live-llm.eval.ts'], { env: { ...process.env, LILKA_EVAL_LIVE: 'false' } });
  expect(disabled.exitCode).toBe(0);
});
test('detects a throughput regression on a comparable host', () => {
  const environment = { platform: 'darwin', arch: 'arm64', runtime: 'bun 1', cpuModel: 'A' };
  const result = compareToBaseline(
    { environment, results: [{ name: 'x', opsPerSecond: 40, latencyMs: { covPercent: 1 } }] },
    { environment, cases: { x: { opsPerSecond: 100, covPercent: 1 } } },
  );
  expect(result.inconclusive).toBe(false);
  expect(result.regressions).toHaveLength(1);
});
