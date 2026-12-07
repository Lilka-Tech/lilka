import { expect, test } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { ACP_TURNS, basicAcpFixtureScenario, runQualitySmoke } from './quality-smoke-cli.mjs';
import { comparisonOrder, extractComparisonMetrics, runRepeatedResourceComparison, summarizeDistribution } from './repeated-resource-comparison.mjs';

const idleProof = () => ({
  status: 'passed',
  configured: { visibleMs: 60000, hiddenMs: 60000, restoreMs: 60000 },
  visible: {
    status: 'observed',
    elapsedMs: 60000,
    meanCpuOneCorePercent: 4,
    endSummedRssBytes: 5,
    endSummedPhysicalFootprintBytes: 6,
    allIdentitiesStable: true,
  },
  hidden: { status: 'observed', elapsedMs: 60000 },
  restored: { status: 'observed', elapsedMs: 60000 },
});
test('paired plan alternates order and cannot claim distributions from fewer than five pairs', () => {
  expect(() => comparisonOrder(4)).toThrow();
  expect(comparisonOrder(5).map((pair) => pair.order.join('/'))).toEqual([
    'baseline/candidate',
    'candidate/baseline',
    'baseline/candidate',
    'candidate/baseline',
    'baseline/candidate',
  ]);
  expect(summarizeDistribution([1, 2, 3, 4, 100])).toMatchObject({ count: 5, p50: 3, p95: 100 });
  expect(summarizeDistribution([null, 1])).toMatchObject({ status: 'unavailable', count: 1 });
});
test('controller preserves every paired sample, stops on failed cleanup and never grants production acceptance', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const artifacts = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'compare-')),
    baseline = { appPath: 'baseline', immutableReference: { referenceRoot: 'pinned', referenceSha256: 'a'.repeat(64) } },
    candidate = { appPath: 'candidate' };
  let calls = 0;
  const run = async (options: any) => {
    expect(options.idleObservation).toEqual({ visibleMs: 60000, hiddenMs: 60000, restoreMs: 60000 });
    expect(options.timeoutMs).toBe(300000);
    calls++;
    return {
      status: 'quality-passed-performance-inconclusive',
      cleanup: { status: 'exit-confirmed', remaining: 0 },
      artifacts: 'private',
      phases: [{ phase: 'ui-backend-endpoint-ready', elapsedMs: calls }],
      quality: { timings: { http: [{ submitToVisibleMs: 1, submitToDurableObservedMs: 2 }], acp: [{ submitToVisibleMs: 3 }] }, idleResources: idleProof() },
    };
  };
  const report = await runRepeatedResourceComparison({ baseline, candidate, artifacts, run });
  expect(calls).toBe(10);
  expect(report.samples).toHaveLength(10);
  expect(report.productionPerformanceAccepted).toBe(false);
  expect(report.hostSharedCausalityEstablished).toBe(false);
  const failed = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'compare-failed-'));
  await expect(
    runRepeatedResourceComparison({
      baseline,
      candidate,
      artifacts: failed,
      run: async () => ({
        ...(await run({ idleObservation: { visibleMs: 60000, hiddenMs: 60000, restoreMs: 60000 }, timeoutMs: 300000 })),
        cleanup: { status: 'failed', remaining: 1 },
      }),
    }),
  ).rejects.toThrow('SAMPLE_NOT_ACCEPTED');
  expect(JSON.parse(await readFile(path.join(failed, 'repeated-resource-comparison.json'), 'utf8')).status).toBe('failed');
});

test('app startup excludes verifier work; missing metrics remain unavailable and identity warnings explicit', async () => {
  expect(
    extractComparisonMetrics({
      phases: [
        { phase: 'app-spawned', elapsedMs: 3000 },
        { phase: 'ui-backend-endpoint-ready', elapsedMs: 4500 },
      ],
    }),
  ).toMatchObject({ startupReadyMs: 1500, orchestratorToReadyMs: 4500 });
  expect(extractComparisonMetrics({ phases: [{ phase: 'ui-backend-endpoint-ready', elapsedMs: 4500 }] }).startupReadyMs).toBeUndefined();
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const artifacts = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'compare-missing-'));
  const report = await runRepeatedResourceComparison({
    baseline: { appPath: 'baseline', immutableReference: {} },
    candidate: { appPath: 'candidate' },
    artifacts,
    run: async () => ({
      status: 'quality-passed-performance-inconclusive',
      cleanup: { status: 'exit-confirmed', remaining: 0 },
      phases: [],
      quality: { idleResources: { ...idleProof(), visible: { status: 'observed', elapsedMs: 60000 } } },
    }),
  });
  expect(report.unavailableMetrics).toContain('startupReadyMs');
  expect(report.unavailableMetrics).toContain('endSummedPhysicalFootprintBytes');
  expect(report.cpuIdentityWarnings).toHaveLength(30);
  expect(report.distributions.startupReadyMs.baseline.status).toBe('unavailable');
  expect(report.productionPerformanceAccepted).toBe(false);
});

test('comparison rejects unsupported hidden capability rather than treating it as a completed M02 observation', async () => {
  const artifacts = await mkdtemp(path.join(process.env.LILKA_DATA_DIR!, 'compare-unavailable-'));
  await expect(
    runRepeatedResourceComparison({
      baseline: { appPath: 'baseline', immutableReference: {} },
      candidate: { appPath: 'candidate' },
      artifacts,
      run: async () => ({
        status: 'quality-passed-performance-inconclusive',
        cleanup: { status: 'exit-confirmed', remaining: 0 },
        quality: { idleResources: { ...idleProof(), hidden: { status: 'unavailable' } } },
      }),
    }),
  ).rejects.toThrow('IDLE_OBSERVATION_NOT_ACCEPTED');
});

test('startup p95 requires 30 samples while raw range, median and paired mean remain available', () => {
  for (const n of [5, 10, 29]) {
    const report = summarizeDistribution(
      Array.from({ length: n }, (_, index) => index + 1),
      { minP95Samples: 30 },
    );
    expect(report.p95).toBeNull();
    expect(report.p95Status).toBe('unavailable-insufficient-min30');
    expect(report.mean).toBe((n + 1) / 2);
    expect(report.min).toBe(1);
    expect(report.max).toBe(n);
    expect(report.p50).toBe(Math.ceil(n / 2));
  }
  expect(
    summarizeDistribution(
      Array.from({ length: 30 }, (_, index) => index + 1),
      { minP95Samples: 30 },
    ),
  ).toMatchObject({ p95: 29, p95Status: 'observed' });
});

test('quality runner rejects invalid observation configuration before launch', async () => {
  await expect(runQualitySmoke({ idleObservation: { visibleMs: Infinity } })).rejects.toThrow('IDLE_INVALID_DURATION');
  await expect(runQualitySmoke({ idleObservation: { restoreMs: 60000, typo: 1 } })).rejects.toThrow('IDLE_INVALID_OBSERVATION_OPTION');
});

test('only pinned baseline declares the exact disposable connection probe, leaving both business turns unchanged', async () => {
  const { validateAcpScenario, isExactReadinessPrompt, ACP_READINESS_PROMPT, matchesAcpTurn } = await import('../fixtures/acp/scenario.mjs');
  const baseline = basicAcpFixtureScenario({ immutableReference: { referenceRoot: 'pinned' } }),
    candidate = basicAcpFixtureScenario();
  expect(baseline.readinessProbe).toEqual({ maxPrompts: 1 });
  expect(candidate.readinessProbe).toBeUndefined();
  expect(() => validateAcpScenario(baseline)).not.toThrow();
  expect(() => validateAcpScenario(candidate)).not.toThrow();
  expect(baseline.turns).toEqual(candidate.turns);
  expect(baseline.turns).toHaveLength(2);
  expect(baseline.turns.map((turn: any) => turn.expectedUserMessage)).toEqual(ACP_TURNS.map((turn) => turn.prompt));
  const envelope = (content: string) => `<messages>\n${JSON.stringify([{ role: 'user', content }])}\n</messages>`;
  expect(isExactReadinessPrompt(envelope(ACP_READINESS_PROMPT))).toBe(true);
  expect(isExactReadinessPrompt(envelope(ACP_READINESS_PROMPT + ' extra'))).toBe(false);
  for (const turn of baseline.turns) {
    expect(matchesAcpTurn(turn, envelope(ACP_READINESS_PROMPT))).toBe(false);
    expect(matchesAcpTurn(turn, envelope(turn.expectedUserMessage))).toBe(true);
  }
});
