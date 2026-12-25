import { describe, expect, it } from 'bun:test';
import {
  aggregateParetoMatrix,
  analyzeLayer2Compounding,
  bootstrapCostPerPassDelta,
  computeCostEfficiencyRatio,
  computeCrossTaskReuseRate,
  computeFrontierGapClosure,
  computeFrontierParityPct,
  computeHarnessUplift,
  computeWilsonInterval,
  createSeededRng,
  evaluateThesisVerdict,
  extractParetoFrontier,
  type ParetoPoint,
} from './statistics';
import type { ModelTier, ParetoNormalizedRunRecord } from './types';

function makeParetoRecord(overrides: Partial<ParetoNormalizedRunRecord>): ParetoNormalizedRunRecord {
  return {
    tier: 'workhorse',
    cellId: 'workhorse::gemini-3-flash-preview::lilka-meta::r1',
    harness: 'lilka-meta',
    layer: 'layer2_stateful',
    dataset: 'hard-stateful',
    taskId: 'h1',
    taskIndex: 1,
    repeatIndex: 1,
    provider: 'google',
    model: 'gemini-3-flash-preview',
    passed: true,
    localPassed: true,
    agentClaimedSuccess: true,
    falsePositiveCompletion: false,
    invariantsTotal: 2,
    invariantsFailed: 0,
    inputTokens: 200_000,
    cachedInputTokens: 120_000,
    cacheWriteTokens: 0,
    outputTokens: 10_000,
    reasoningTokens: 0,
    firstTurnInputTokens: 5_000,
    durationMs: 45_000,
    modelCallCount: 4,
    toolCallCount: 8,
    toolErrorCount: 0,
    hookMutationCount: 0,
    artifactsCreated: 0,
    artifactsModified: 0,
    artifactsInvoked: 0,
    costUsdOverride: 0.1,
    ...overrides,
  };
}

describe('Pareto statistics — Wilson 95% CI', () => {
  it('computes accurate small-sample Wilson bounds for n=6 and n=20 including 0% and 100% edges', () => {
    const empty = computeWilsonInterval(0, 0);
    expect(empty.point).toBe(0);
    expect(empty.lower).toBe(0);
    expect(empty.upper).toBe(0);

    const fourOfSix = computeWilsonInterval(4, 6);
    expect(fourOfSix.point).toBeCloseTo(0.666667, 5);
    expect(fourOfSix.lower).toBeGreaterThan(0.28);
    expect(fourOfSix.lower).toBeLessThan(0.32);
    expect(fourOfSix.upper).toBeGreaterThan(0.9);
    expect(fourOfSix.upper).toBeLessThan(0.93);

    const zeroOfSix = computeWilsonInterval(0, 6);
    expect(zeroOfSix.lower).toBe(0);
    expect(zeroOfSix.upper).toBeGreaterThan(0.35);
    expect(zeroOfSix.upper).toBeLessThan(0.45);

    const allTwenty = computeWilsonInterval(20, 20);
    expect(allTwenty.point).toBe(1);
    expect(allTwenty.lower).toBeGreaterThan(0.83);
    expect(allTwenty.upper).toBe(1);
  });
});

describe('Pareto statistics — Pareto frontier extraction', () => {
  const samplePoints: ParetoPoint[] = [
    { id: 'weak-peer', tier: 'weak', model: 'm-weak', harness: 'goose', passRate: 0.3, costPerTaskUsd: 0.05, costPerPassUsd: 0.1667 },
    { id: 'weak-meta', tier: 'weak', model: 'm-weak', harness: 'lilka-meta', passRate: 0.55, costPerTaskUsd: 0.06, costPerPassUsd: 0.1091 },
    { id: 'work-peer', tier: 'workhorse', model: 'm-work', harness: 'claude-code', passRate: 0.5, costPerTaskUsd: 0.15, costPerPassUsd: 0.3 },
    { id: 'work-meta', tier: 'workhorse', model: 'm-work', harness: 'lilka-meta', passRate: 0.85, costPerTaskUsd: 0.16, costPerPassUsd: 0.1882 },
    { id: 'front-peer', tier: 'frontier', model: 'm-front', harness: 'claude-code', passRate: 0.9, costPerTaskUsd: 0.65, costPerPassUsd: 0.7222 },
    { id: 'work-zero', tier: 'workhorse', model: 'm-work', harness: 'broken', passRate: 0, costPerTaskUsd: 0.2, costPerPassUsd: null },
  ];

  it('extracts non-dominated frontier sorted ascending by costPerTask', () => {
    const result = extractParetoFrontier(samplePoints, 'costPerTask');
    expect(result.frontier.map((p) => p.id)).toEqual(['weak-peer', 'weak-meta', 'work-meta', 'front-peer']);
    const dominatedIds = result.dominated.map((d) => d.point.id).sort();
    expect(dominatedIds).toEqual(['work-peer', 'work-zero']);
    const workPeerDom = result.dominated.find((d) => d.point.id === 'work-peer');
    expect(workPeerDom?.dominatedBy).toContain('weak-meta');
  });

  it('extracts non-dominated frontier using costPerPass and treats null costPerPass as dominated by passing points', () => {
    const result = extractParetoFrontier(samplePoints, 'costPerPass');
    expect(result.frontier.map((p) => p.id)).toEqual(['weak-meta', 'work-meta', 'front-peer']);
    const dominatedIds = result.dominated.map((d) => d.point.id).sort();
    expect(dominatedIds).toEqual(['weak-peer', 'work-peer', 'work-zero']);
  });
});

describe('Pareto statistics — Uplift, Frontier Gap Closure, Cost Efficiency & Bootstrap CI', () => {
  it('computes Harness Uplift, Frontier Gap Closure, Frontier Parity %, and Cost Efficiency Ratio accurately', () => {
    expect(computeHarnessUplift(0.8, 0.4)).toBeCloseTo(0.4, 6);

    const closed = computeFrontierGapClosure(0.75, 0.35, 0.85);
    expect(closed.gapClosurePct).toBe(80);
    expect(closed.status).toBe('closed');

    const exceeded = computeFrontierGapClosure(0.95, 0.4, 0.9);
    expect(exceeded.gapClosurePct).toBe(110);
    expect(exceeded.status).toBe('exceeded_frontier');

    const regressed = computeFrontierGapClosure(0.25, 0.4, 0.9);
    expect(regressed.gapClosurePct).toBe(-30);
    expect(regressed.status).toBe('regressed');

    const noGap = computeFrontierGapClosure(0.8, 0.8, 0.7);
    expect(noGap.gapClosurePct).toBeNull();
    expect(noGap.status).toBe('no_positive_gap');

    expect(computeFrontierParityPct(0.85, 1.0)).toBe(85);
    expect(computeFrontierParityPct(0.8, 0.8)).toBe(100);
    expect(computeFrontierParityPct(0.9, 0.75)).toBe(120);
    expect(computeFrontierParityPct(0.5, 0)).toBeNull();

    expect(computeCostEfficiencyRatio(1.2, 0.4)).toBe(3);
    expect(computeCostEfficiencyRatio(null, 0.4)).toBeNull();
    expect(computeCostEfficiencyRatio(1.2, 0)).toBeNull();
  });

  it('produces deterministic seeded bootstrap CIs for cost-per-pass deltas', () => {
    const rngA = createSeededRng(42);
    const rngB = createSeededRng(42);
    expect([rngA(), rngA(), rngA()]).toEqual([rngB(), rngB(), rngB()]);

    const frontierSamples = [
      { passed: true, costUsd: 1.0 },
      { passed: true, costUsd: 1.2 },
      { passed: false, costUsd: 1.1 },
      { passed: true, costUsd: 0.9 },
      { passed: true, costUsd: 1.0 },
      { passed: true, costUsd: 1.3 },
    ];
    const smallLilkaSamples = [
      { passed: true, costUsd: 0.2 },
      { passed: true, costUsd: 0.25 },
      { passed: true, costUsd: 0.22 },
      { passed: false, costUsd: 0.18 },
      { passed: true, costUsd: 0.24 },
      { passed: true, costUsd: 0.21 },
    ];

    const run1 = bootstrapCostPerPassDelta(frontierSamples, smallLilkaSamples, { iterations: 1000, seed: 12345 });
    const run2 = bootstrapCostPerPassDelta(frontierSamples, smallLilkaSamples, { iterations: 1000, seed: 12345 });

    expect(run1).toEqual(run2);
    expect(run1.validIterations).toBeGreaterThan(950);
    expect(run1.observedDeltaUsdPerPass).not.toBeNull();
    expect(run1.observedDeltaUsdPerPass as number).toBeLessThan(-0.9);
    expect(run1.deltaCi95).not.toBeNull();
    expect(run1.deltaCi95![0]).toBeLessThan(run1.deltaCi95![1]);
    expect(run1.deltaCi95![1]).toBeLessThan(0);
    expect(run1.observedEfficiencyRatio).toBeGreaterThan(4);
    expect(run1.efficiencyRatioCi95![0]).toBeGreaterThan(2);
  });
});

describe('Pareto statistics — Cross-task reuse, Layer 2 compounding & Thesis Verdict', () => {
  it('computes exact cross-task artifact reuse across steps t=1..N', () => {
    const records: ParetoNormalizedRunRecord[] = [
      makeParetoRecord({
        taskId: 'h1',
        taskIndex: 1,
        selfAuthoring: {
          created: ['.agents/tools/run_gates.ts', '.agents/hooks/guard.ts', '.agents/tools/one_off.ts'],
          modified: [],
          invokedCreatedTools: ['run_gates'],
          triggeredCreatedHooks: [],
        },
      }),
      makeParetoRecord({
        taskId: 'h2',
        taskIndex: 2,
        selfAuthoring: {
          created: [],
          modified: [],
          invokedCreatedTools: ['run_gates'],
          triggeredCreatedHooks: ['guard'],
        },
      }),
      makeParetoRecord({
        taskId: 'h3',
        taskIndex: 3,
        selfAuthoring: {
          created: [],
          modified: [],
          invokedCreatedTools: ['run_gates'],
          triggeredCreatedHooks: ['guard'],
        },
      }),
    ];
    // 2 of 3 created artifacts (run_gates, guard) were reused in subsequent steps t' > t
    expect(computeCrossTaskReuseRate(records)).toBeCloseTo(2 / 3, 5);

    // Line UUID invocations bind to db:line/* and co-created db:agent/* from the creation step
    const lineReuseRecords: ParetoNormalizedRunRecord[] = [
      makeParetoRecord({
        taskId: 'h1',
        taskIndex: 1,
        selfAuthoring: {
          created: ['db:agent/FeatureImplementer', 'db:agent/AdversarialReviewer', 'db:line/FeatureDeliveryLine'],
          modified: [],
          invokedCreatedTools: ['line:62132378-64f3-4a9a-b78e-2d34540e8644'],
          triggeredCreatedHooks: [],
        },
      }),
      makeParetoRecord({
        taskId: 'h2',
        taskIndex: 2,
        selfAuthoring: {
          created: [],
          modified: [],
          invokedCreatedTools: ['line:62132378-64f3-4a9a-b78e-2d34540e8644'],
          triggeredCreatedHooks: [],
        },
      }),
    ];
    expect(computeCrossTaskReuseRate(lineReuseRecords)).toBe(1);
  });

  it('evaluates PROVEN when Same-Model Dominance, Pareto Frontier Win, and Layer 2 Compounding all pass', () => {
    const buildSeries = (params: {
      tier: ModelTier;
      model: string;
      harness: string;
      passes: boolean[];
      costs: number[];
      invFails: number[];
      withReuse?: boolean;
    }): ParetoNormalizedRunRecord[] =>
      params.passes.map((passed, idx) =>
        makeParetoRecord({
          tier: params.tier,
          model: params.model,
          harness: params.harness,
          cellId: `${params.tier}::${params.model}::${params.harness}::r1`,
          taskId: `h${idx + 1}`,
          taskIndex: idx + 1,
          passed,
          localPassed: passed,
          costUsdOverride: params.costs[idx],
          invariantsTotal: 2,
          invariantsFailed: params.invFails[idx],
          selfAuthoring: params.withReuse
            ? {
                created: idx === 0 ? ['.agents/tools/repo_gates.ts', '.agents/hooks/no_any.ts'] : [],
                modified: [],
                invokedCreatedTools: idx >= 1 ? ['repo_gates'] : [],
                triggeredCreatedHooks: idx >= 1 ? ['no_any'] : [],
              }
            : undefined,
        }),
      );

    const records: ParetoNormalizedRunRecord[] = [
      // Workhorse: single lilka-meta dominates peer harnesses (claude-code, goose), with decreasing cost/errors and 100% reuse
      ...buildSeries({
        tier: 'workhorse',
        model: 'gemini-3-flash-preview',
        harness: 'lilka-meta',
        passes: [false, true, true, true, true, true], // 5/6 = 83.3%
        costs: [0.3, 0.2, 0.16, 0.14, 0.12, 0.11], // total 1.03, USD/Pass = 0.206
        invFails: [1, 0, 0, 0, 0, 0],
        withReuse: true,
      }),
      ...buildSeries({
        tier: 'workhorse',
        model: 'gemini-3-flash-preview',
        harness: 'goose',
        passes: [true, false, true, false, true, false], // 3/6 = 50%
        costs: [0.18, 0.19, 0.2, 0.21, 0.22, 0.22],
        invFails: [0, 1, 0, 1, 1, 1],
      }),
      ...buildSeries({
        tier: 'workhorse',
        model: 'gemini-3-flash-preview',
        harness: 'claude-code',
        passes: [true, true, true, true, false, false], // 4/6 = 66.7%
        costs: [0.2, 0.2, 0.21, 0.22, 0.23, 0.24],
        invFails: [0, 0, 0, 1, 1, 1],
      }),
      // Frontier anchor: 5/6 = 83.3% at ~5x higher USD/Pass
      ...buildSeries({
        tier: 'frontier',
        model: 'gemini-3.1-pro-preview',
        harness: 'claude-code',
        passes: [true, true, true, true, true, false], // 5/6 = 83.3%
        costs: [0.95, 1.0, 1.05, 1.0, 1.1, 1.0], // total 6.10, USD/Pass = 1.22
        invFails: [0, 0, 0, 0, 0, 1],
      }),
    ];

    const cells = aggregateParetoMatrix(records, { repeatsK: 1 });
    expect(cells.length).toBe(4);

    const compounding = analyzeLayer2Compounding(records);
    expect(compounding.available).toBe(true);
    expect(compounding.costTrendDeltaUsd).toBeLessThan(0);
    expect(compounding.errorTrendDelta).toBeLessThan(0);
    expect(compounding.crossTaskReuseRate).toBe(1);

    const verdict = evaluateThesisVerdict(records, { repeatsK: 1, bootstrapSeed: 77 });
    expect(verdict.overallVerdict).toBe('PROVEN');
    expect(verdict.criteria.map((c) => c.status)).toEqual(['passed', 'passed', 'passed']);
    expect(verdict.comparisons[0].smallLilkaHarness).toBe('lilka-meta');
    expect(verdict.comparisons[0].smallBaseHarness).toBe('claude-code');
    expect(verdict.comparisons[0].frontierParityPct).toBe(100);
    expect(verdict.comparisons[0].costEfficiencyRatio).toBeGreaterThan(5);
    expect(verdict.comparisons[0].scoreRatioToFrontier).toBeCloseTo(1, 3);
  });

  it('marks Same-Model Dominance as failed (not partial) when lilka-meta loses to same-model peer and keeps Frontier Parity % defined on no_positive_gap', () => {
    const records: ParetoNormalizedRunRecord[] = [
      makeParetoRecord({ tier: 'workhorse', model: 'gemini-3-flash-preview', harness: 'lilka-meta', taskId: 'h1', passed: true, costUsdOverride: 0.1 }),
      makeParetoRecord({ tier: 'workhorse', model: 'gemini-3-flash-preview', harness: 'lilka-meta', taskId: 'h2', passed: false, costUsdOverride: 0.1 }),
      makeParetoRecord({ tier: 'workhorse', model: 'gemini-3-flash-preview', harness: 'claude-code', taskId: 'h1', passed: true, costUsdOverride: 0.15 }),
      makeParetoRecord({ tier: 'workhorse', model: 'gemini-3-flash-preview', harness: 'claude-code', taskId: 'h2', passed: true, costUsdOverride: 0.15 }),
      makeParetoRecord({ tier: 'frontier', model: 'gemini-3.1-pro-preview', harness: 'claude-code', taskId: 'h1', passed: true, costUsdOverride: 0.8 }),
      makeParetoRecord({ tier: 'frontier', model: 'gemini-3.1-pro-preview', harness: 'claude-code', taskId: 'h2', passed: true, costUsdOverride: 0.8 }),
    ];

    const verdict = evaluateThesisVerdict(records, { repeatsK: 1, bootstrapSeed: 11 });
    const dominance = verdict.criteria.find((c) => c.name === 'Same-Model Dominance');
    expect(dominance?.status).toBe('failed');
    expect(verdict.comparisons[0].frontierGapClosure.status).toBe('no_positive_gap');
    expect(verdict.comparisons[0].frontierGapClosure.gapClosurePct).toBeNull();
    expect(verdict.comparisons[0].frontierParityPct).toBe(50);
  });

  it('returns INSUFFICIENT_DATA when records are empty', () => {
    const verdict = evaluateThesisVerdict([]);
    expect(verdict.overallVerdict).toBe('INSUFFICIENT_DATA');
    expect(verdict.criteria.every((c) => c.status === 'insufficient_data')).toBe(true);
  });
});
