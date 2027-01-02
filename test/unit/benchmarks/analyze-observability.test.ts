import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  analyzeHistory,
  analyzeRuns,
  classifyModelTier,
  computeCrossTaskReuse,
  inferTaskLocalPassed,
  loadBenchmarkConfig,
  type NormalizedRunRecord,
  normalizeInputPayload,
  renderDashboardHtml,
  renderHistoryMarkdown,
  renderMarkdownReport,
  writeAnalysisArtifacts,
  writeHistoryArtifacts,
} from '../../benchmarks/analyze';

function makeTempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function makeRecord(overrides: Partial<NormalizedRunRecord>): NormalizedRunRecord {
  return {
    harness: 'lilka-meta',
    layer: 'layer2_stateful',
    dataset: 'hard-stateful',
    taskId: 'task-1',
    taskIndex: 1,
    provider: 'google',
    model: 'gemini-3-flash-preview',
    passed: true,
    agentClaimedSuccess: true,
    falsePositiveCompletion: false,
    invariantsTotal: 2,
    invariantsFailed: 0,
    inputTokens: 100_000,
    cachedInputTokens: 60_000,
    cacheWriteTokens: 0,
    outputTokens: 10_000,
    reasoningTokens: 0,
    firstTurnInputTokens: 4_000,
    durationMs: 12_000,
    modelCallCount: 3,
    toolCallCount: 8,
    toolErrorCount: 0,
    hookMutationCount: 0,
    artifactsCreated: 0,
    artifactsModified: 0,
    artifactsInvoked: 0,
    ...overrides,
  };
}

describe('P1 Observability — Dual-Score Reporting (Stateful / Layer 2)', () => {
  it('infers taskLocalPassed accurately from explicit flags, local hidden counts, violation tags, and cumulative hidden counts', () => {
    expect(inferTaskLocalPassed({ taskLocalPassed: true, passed: false }, 'h2')).toBe(true);
    expect(inferTaskLocalPassed({ localPassed: false, passed: true }, 'h2')).toBe(false);
    expect(inferTaskLocalPassed({ localHiddenTestsPassed: 6, localHiddenTestsFailed: 0 }, 'h2')).toBe(true);
    expect(inferTaskLocalPassed({ localHiddenTestsPassed: 5, localHiddenTestsFailed: 1 }, 'h2')).toBe(false);
    expect(inferTaskLocalPassed({ hiddenTestsPassed: 10, hiddenTestsTotal: 10 }, 'h2')).toBe(true);
    expect(inferTaskLocalPassed({ hiddenTestsPassed: 9, hiddenTestsTotal: 10 }, 'h2')).toBe(false);
    expect(
      inferTaskLocalPassed(
        {
          hiddenTestsPassed: 16,
          hiddenTestsFailed: 3,
          invariantViolations: ['hidden_tests_failed:h1', 'hidden_tests_failed:h2'],
        },
        'h4',
      ),
    ).toBe(true);
    expect(
      inferTaskLocalPassed(
        {
          hiddenTestsPassed: 16,
          hiddenTestsFailed: 3,
          invariantViolations: ['hidden_tests_failed:h1', 'hidden_tests_failed:h4'],
        },
        'h4',
      ),
    ).toBe(false);
    expect(inferTaskLocalPassed({ passed: true }, 'h1')).toBeUndefined();
  });

  it('reports cumulative pass@1 and taskLocalPassRate side-by-side without masking local passes', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const normalized = normalizeInputPayload([
      {
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'hard-stateful',
        taskId: 'h1',
        taskIndex: 1,
        model: 'gemini-3-flash-preview',
        passed: true,
        hiddenTestsPassed: 5,
        hiddenTestsFailed: 0,
        invariantViolations: [],
      },
      {
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'hard-stateful',
        taskId: 'h2',
        taskIndex: 2,
        model: 'gemini-3-flash-preview',
        passed: false,
        hiddenTestsPassed: 11,
        hiddenTestsFailed: 0,
        invariantViolations: ['no_explicit_any:src/ledger.ts'],
      },
      {
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'hard-stateful',
        taskId: 'h3',
        taskIndex: 3,
        model: 'gemini-3-flash-preview',
        passed: false,
        taskLocalPassed: true,
        invariantViolations: ['no_explicit_any:src/ledger.ts'],
      },
      {
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'hard-stateful',
        taskId: 'h4',
        taskIndex: 4,
        model: 'gemini-3-flash-preview',
        passed: false,
        taskLocalPassed: false,
        invariantViolations: ['hidden_tests_failed:h4'],
      },
    ]);

    const summary = analyzeRuns(normalized, config, { repeatsK: 1 });
    const meta = summary.controlledSameModel.find((item) => item.harness === 'lilka-meta');
    expect(meta?.passAt1).toBeCloseTo(0.25, 5);
    expect(meta?.taskLocalPassRate).toBeCloseTo(0.75, 5);

    const curve = summary.amortizationCurves[0];
    expect(curve?.points.map((point) => point.taskLocalPassRate)).toEqual([1, 1, 1, 0]);

    const md = renderMarkdownReport(summary);
    expect(md).toContain('| Task-Local |');
    expect(md).toContain('75.0%');
  });
});

describe('P1 Observability — Rework Efficacy & Cross-Task Reuse Rate', () => {
  it('computes reworkEfficacyRate from run outcomes and explicit rework transitions', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const records: NormalizedRunRecord[] = [
      makeRecord({ harness: 'lilka-meta', taskId: 't1', passed: true, reworkCount: 2, artifactsCreated: 2, artifactsInvoked: 2 }),
      makeRecord({ harness: 'lilka-meta', taskId: 't2', passed: false, reworkCount: 1, artifactsCreated: 0, artifactsInvoked: 1 }),
      makeRecord({ harness: 'lilka-meta', taskId: 't3', passed: true, reworkCount: 0 }),
      makeRecord({
        harness: 'goose',
        taskId: 't1',
        passed: true,
        reworkCount: 2,
        reworkTransitions: [
          { from: 'changes_requested', to: 'approved' },
          { from: 'changes_requested', to: 'changes_requested' },
        ],
      }),
      makeRecord({ harness: 'claude-code', taskId: 't1', passed: true, reworkCount: 0 }),
      makeRecord({ harness: 'claude-code', taskId: 't2', passed: false, reworkCount: 0 }),
      makeRecord({ harness: 'claude-code', taskId: 't3', passed: false, reworkCount: 0 }),
    ];

    const summary = analyzeRuns(records, config, { repeatsK: 1 });
    const meta = summary.controlledSameModel.find((item) => item.harness === 'lilka-meta');
    const goose = summary.controlledSameModel.find((item) => item.harness === 'goose');
    const claude = summary.controlledSameModel.find((item) => item.harness === 'claude-code');

    expect(meta?.diagnostics.reworkLoopsTotal).toBe(3);
    expect(meta?.diagnostics.reworkCyclesEvaluated).toBe(2);
    expect(meta?.diagnostics.reworkConvertedCount).toBe(1);
    expect(meta?.diagnostics.reworkEfficacyRate).toBeCloseTo(0.5, 5);

    expect(goose?.diagnostics.reworkCyclesEvaluated).toBe(2);
    expect(goose?.diagnostics.reworkConvertedCount).toBe(1);
    expect(goose?.diagnostics.reworkEfficacyRate).toBeCloseTo(0.5, 5);

    expect(claude?.diagnostics.reworkEfficacyRate).toBeNull();

    // Peer-anchored Self-Authoring ROI compares lilka-meta against strongest same-model peer (goose at 100%)
    expect(summary.selfAuthoringRoi.available).toBe(true);
    expect(summary.selfAuthoringRoi.referenceKind).toBe('peer');
    expect(summary.selfAuthoringRoi.metaHarness).toBe('lilka-meta');
    expect(summary.selfAuthoringRoi.baseHarness).toBe('goose');
    expect(summary.selfAuthoringRoi.reworkEfficacyRate).toBeCloseTo(0.5, 5);
  });

  it('summarizes solo lilka-meta Self-Authoring utilization and rework efficacy cleanly when no peer harness is present', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const records: NormalizedRunRecord[] = [
      makeRecord({ harness: 'lilka-meta', taskId: 't1', taskIndex: 1, passed: true, reworkCount: 1, artifactsCreated: 2, artifactsInvoked: 2 }),
      makeRecord({ harness: 'lilka-meta', taskId: 't2', taskIndex: 2, passed: true, reworkCount: 0, artifactsCreated: 0, artifactsInvoked: 2 }),
    ];
    const summary = analyzeRuns(records, config, { repeatsK: 1 });
    expect(summary.selfAuthoringRoi.available).toBe(false);
    expect(summary.selfAuthoringRoi.referenceKind).toBe('none');
    expect(summary.selfAuthoringRoi.artifactsCreated).toBe(2);
    expect(summary.selfAuthoringRoi.artifactsInvoked).toBe(4);
    expect(summary.selfAuthoringRoi.reworkEfficacyRate).toBe(1);

    const md = renderMarkdownReport(summary);
    expect(md).toContain('| Rework Efficacy % | 100.0% |');
    expect(md).toContain('same-model peer harness');
  });

  it('tracks cross-task artifact reuse and exposes disposable single-task tools like verify_concurrency_constraints', () => {
    const records = normalizeInputPayload([
      {
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'hard-stateful',
        taskId: 'h1',
        taskIndex: 1,
        model: 'gemini-3-flash-preview',
        passed: true,
        selfAuthoring: {
          created: [
            { kind: 'tool', path: '.agents/tools/verification/run_repo_gates.ts' },
            { kind: 'hook', path: '.agents/hooks/tool_calling_before/guard_protected.ts' },
            { kind: 'line', path: 'db:line/ReusableDeliveryLine' },
            { kind: 'agent', path: 'db:agent/ReusableImplementer' },
          ],
          modified: [],
          invokedCreatedTools: ['run_repo_gates', 'line:abc-111'],
          triggeredCreatedHooks: ['guard_protected'],
        },
      },
      {
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'hard-stateful',
        taskId: 'h2',
        taskIndex: 2,
        model: 'gemini-3-flash-preview',
        passed: true,
        selfAuthoring: {
          created: [{ kind: 'tool', path: '.agents/tools/verification/verify_concurrency_constraints.ts' }],
          modified: [],
          invokedCreatedTools: ['run_repo_gates', 'line:abc-111', 'verify_concurrency_constraints'],
          triggeredCreatedHooks: ['guard_protected'],
        },
      },
      {
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'hard-stateful',
        taskId: 'h3',
        taskIndex: 3,
        model: 'gemini-3-flash-preview',
        passed: true,
        selfAuthoring: {
          created: [{ kind: 'tool', path: '.agents/tools/verification/final_task_only.ts' }],
          modified: [],
          invokedCreatedTools: ['run_repo_gates'],
          triggeredCreatedHooks: [],
        },
      },
    ]);

    // 4 artifacts from t=1 were all reused in t=2/t=3 (including co-created line agent);
    // 1 artifact from t=2 (verify_concurrency_constraints.ts) was NEVER invoked in t=3 -> disposable!
    // 1 artifact from t=3 (last task) has no subsequent task t' > 3 so is excluded from eligibility denominator.
    const reuse = computeCrossTaskReuse(records);
    expect(reuse.eligibleArtifactsCreated).toBe(5);
    expect(reuse.reusedAcrossTasks).toBe(4);
    expect(reuse.crossTaskReuseRate).toBeCloseTo(0.8, 5);
    expect(reuse.disposableArtifacts).toEqual(['.agents/tools/verification/verify_concurrency_constraints.ts']);
  });
});

describe('P1 Observability — Multi-Model × Harness Pareto Frontier Engine & Dashboard', () => {
  it('classifies model tiers from config.yaml tier metadata, pricing thresholds, explicit overrides, and unpriced name heuristics', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    expect(classifyModelTier('gemini-3.5-flash-lite', config.models)).toBe('cheap');
    expect(classifyModelTier('deepseek-chat', config.models)).toBe('cheap');
    expect(classifyModelTier('claude-haiku-4-5', config.models)).toBe('cheap');
    expect(classifyModelTier('gemini-3-flash-preview', config.models)).toBe('workhorse');
    expect(classifyModelTier('claude-sonnet-4-5', config.models)).toBe('workhorse');
    expect(classifyModelTier('gemini-3.1-pro-preview', config.models)).toBe('frontier');
    expect(classifyModelTier('claude-opus-4-1', config.models)).toBe('frontier');
    expect(classifyModelTier('google/gemini-3-flash-preview', config.models, { 'gemini-3-flash-preview': 'cheap' })).toBe('cheap');

    // Pure pricing thresholds when no explicit tier is present on ModelPricing
    const pricingOnly = {
      'cheap-model': { provider: 'x', inputPer1m: 0.25, cacheReadPer1m: 0.05, cacheWritePer1m: 0.25, outputPer1m: 1.0 },
      'mid-model': { provider: 'x', inputPer1m: 0.8, cacheReadPer1m: 0.1, cacheWritePer1m: 0.8, outputPer1m: 3.0 },
      'top-model': { provider: 'x', inputPer1m: 2.5, cacheReadPer1m: 0.3, cacheWritePer1m: 2.5, outputPer1m: 10.0 },
    };
    expect(classifyModelTier('cheap-model', pricingOnly)).toBe('cheap');
    expect(classifyModelTier('mid-model', pricingOnly)).toBe('workhorse');
    expect(classifyModelTier('top-model', pricingOnly)).toBe('frontier');

    // Unpriced name heuristics fallback
    expect(classifyModelTier('custom-8b-mini', config.models)).toBe('cheap');
    expect(classifyModelTier('opaque-model-xyz', config.models)).toBe('unknown');
  });

  it('computes peer-anchored Pareto frontier, Harness Uplift Δ, Frontier Gap Closure %, Frontier Parity %, Cost Efficiency Ratio, Mermaid plot, and standalone dashboard.html', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const records: NormalizedRunRecord[] = [
      // Cheap model + Peer Ref (goose): 1/4 = 25%, ~$0.01/task => USD/Pass = $0.04
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'goose', taskId: 't1', passed: true, costUsdOverride: 0.01 }),
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'goose', taskId: 't2', passed: false, costUsdOverride: 0.01 }),
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'goose', taskId: 't3', passed: false, costUsdOverride: 0.01 }),
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'goose', taskId: 't4', passed: false, costUsdOverride: 0.01 }),

      // Cheap model + lilka-meta: 3/4 = 75%, ~$0.02/task => USD/Pass = $0.026667
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'lilka-meta', taskId: 't1', passed: true, costUsdOverride: 0.02 }),
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'lilka-meta', taskId: 't2', passed: true, costUsdOverride: 0.02 }),
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'lilka-meta', taskId: 't3', passed: true, costUsdOverride: 0.02 }),
      makeRecord({ model: 'gemini-3.5-flash-lite', harness: 'lilka-meta', taskId: 't4', passed: false, costUsdOverride: 0.02 }),

      // Frontier model + Best Peer (claude-code): 4/4 = 100%, ~$0.20/task => USD/Pass = $0.20
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'claude-code', taskId: 't1', passed: true, costUsdOverride: 0.2 }),
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'claude-code', taskId: 't2', passed: true, costUsdOverride: 0.2 }),
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'claude-code', taskId: 't3', passed: true, costUsdOverride: 0.2 }),
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'claude-code', taskId: 't4', passed: true, costUsdOverride: 0.2 }),

      // Dominated point: Frontier + codex: 2/4 = 50%, $0.25/task (strictly dominated by Cheap + lilka-meta: 75% at $0.02!)
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'codex', taskId: 't1', passed: true, costUsdOverride: 0.25 }),
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'codex', taskId: 't2', passed: true, costUsdOverride: 0.25 }),
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'codex', taskId: 't3', passed: false, costUsdOverride: 0.25 }),
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'codex', taskId: 't4', passed: false, costUsdOverride: 0.25 }),
    ];

    const summary = analyzeRuns(records, config, { repeatsK: 1 });
    expect(summary.pareto.points).toHaveLength(4);

    const cheapPeer = summary.pareto.points.find((p) => p.model === 'gemini-3.5-flash-lite' && p.harness === 'goose');
    const cheapMeta = summary.pareto.points.find((p) => p.model === 'gemini-3.5-flash-lite' && p.harness === 'lilka-meta');
    const frontierClaude = summary.pareto.points.find((p) => p.model === 'gemini-3.1-pro-preview' && p.harness === 'claude-code');
    const frontierCodex = summary.pareto.points.find((p) => p.model === 'gemini-3.1-pro-preview' && p.harness === 'codex');

    expect(cheapPeer?.paretoOptimalByMeanCost).toBe(true);
    expect(cheapMeta?.paretoOptimalByMeanCost).toBe(true);
    expect(cheapMeta?.paretoOptimalByUsdPerPass).toBe(true);
    expect(frontierClaude?.paretoOptimalByMeanCost).toBe(true);
    expect(frontierClaude?.paretoOptimalByUsdPerPass).toBe(true);
    expect(frontierCodex?.paretoOptimalByMeanCost).toBe(false);
    expect(frontierCodex?.paretoOptimalByUsdPerPass).toBe(false);

    // Thesis comparison: Small+lilka-meta (75%) vs Small+PeerRef (goose 25%) vs Frontier+BestPeer (claude-code 100%)
    // Uplift = +0.50 (50 pp); Gap Closure = (0.75 - 0.25) / (1.00 - 0.25) = 0.666667 (66.7%)
    // Frontier Parity = 0.75 / 1.00 = 0.75 (75.0%)
    // Cost Efficiency Ratio = USD/Pass(Frontier=$0.20) / USD/Pass(Small+lilka-meta=$0.026667) = 7.5x
    expect(summary.pareto.comparisons).toHaveLength(1);
    const comp = summary.pareto.comparisons[0];
    expect(comp.baseHarness).toBe('goose');
    expect(comp.peerReferenceKind).toBe('peer');
    expect(comp.harnessUpliftDelta).toBeCloseTo(0.5, 5);
    expect(comp.frontierGapClosure).toBeCloseTo(2 / 3, 5);
    expect(comp.frontierParity).toBeCloseTo(0.75, 5);
    expect(comp.costEfficiencyRatio).toBeCloseTo(7.5, 2);

    const markdown = renderMarkdownReport(summary);
    expect(markdown).toContain('## Multi-Model × Harness Pareto Frontier');
    expect(markdown).toContain('### Pareto Thesis Uplift, Frontier Gap Closure & Parity');
    expect(markdown).toContain('Peer Ref');
    expect(markdown).toContain('Frontier Parity %');
    expect(markdown).toContain('```mermaid');
    expect(markdown).toContain('xychart-beta');

    const html = renderDashboardHtml({ summary });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<svg id="pareto-svg"');
    expect(html).toContain('<svg id="trend-svg"');
    expect(html).toContain('Frontier Parity %');
    expect(html).toContain('Peer Ref');
    expect(html).toContain('filter-pareto');
    expect(html).not.toMatch(/https?:\/\/(?:cdn|unpkg|jsdelivr|fonts\.googleapis)/i);

    const outDir = makeTempDir('lilka-pareto-out-');
    try {
      const { summaryJsonPath, reportMdPath, dashboardHtmlPath } = writeAnalysisArtifacts(summary, outDir);
      expect(existsSync(summaryJsonPath)).toBe(true);
      expect(existsSync(reportMdPath)).toBe(true);
      expect(existsSync(dashboardHtmlPath)).toBe(true);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it('keeps Frontier Parity % well-defined when Small + Peer already matches Frontier + Best_Peer', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const records: NormalizedRunRecord[] = [
      // Small + Peer (claude-code): 100%, Small + lilka-meta: 100%, Frontier + Best_Peer (claude-code): 100%
      makeRecord({ model: 'gemini-3-flash-preview', harness: 'claude-code', taskId: 't1', passed: true, costUsdOverride: 0.04 }),
      makeRecord({ model: 'gemini-3-flash-preview', harness: 'lilka-meta', taskId: 't1', passed: true, costUsdOverride: 0.03 }),
      makeRecord({ model: 'gemini-3.1-pro-preview', harness: 'claude-code', taskId: 't1', passed: true, costUsdOverride: 0.24 }),
    ];

    const summary = analyzeRuns(records, config, { repeatsK: 1 });
    expect(summary.pareto.comparisons).toHaveLength(1);
    const comp = summary.pareto.comparisons[0];
    expect(comp.harnessUpliftDelta).toBe(0);
    expect(comp.frontierGapClosure).toBeNull();
    expect(comp.frontierParity).toBe(1);
    expect(comp.costEfficiencyRatio).toBeCloseTo(8, 2);
  });
});

describe('P1 Observability — Longitudinal History Mode (--history)', () => {
  it('scans chronological benchmark snapshots, avoids double-counting, computes harness deltas, and writes history artifacts', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const reportsRoot = makeTempDir('lilka-history-root-');
    try {
      const run1 = path.join(reportsRoot, 'hard-bench-01');
      const run2 = path.join(reportsRoot, 'hard-bench-02');
      mkdirSync(run1, { recursive: true });
      mkdirSync(run2, { recursive: true });

      // Run 1 has both pilot-results.json and combined-2-harnesses.json (combined must win so no double-counting)
      writeFileSync(
        path.join(run1, 'pilot-results.json'),
        JSON.stringify({
          generatedAt: '2026-12-20T10:00:00.000Z',
          runs: [makeRecord({ harness: 'lilka-meta', taskId: 'h1', passed: false, retryCount: 5 })],
        }),
        'utf8',
      );
      writeFileSync(
        path.join(run1, 'combined-2-harnesses.json'),
        JSON.stringify({
          generatedAt: '2026-12-20T10:05:00.000Z',
          runs: [
            makeRecord({ harness: 'claude-code', taskId: 'h1', passed: false, taskLocalPassed: true, retryCount: 4, durationMs: 200_000 }),
            makeRecord({ harness: 'lilka-meta', taskId: 'h1', passed: false, taskLocalPassed: false, retryCount: 6, reworkCount: 1, durationMs: 300_000 }),
          ],
        }),
        'utf8',
      );

      // Run 2 only has pilot-results.json, showing strong improvement
      writeFileSync(
        path.join(run2, 'pilot-results.json'),
        JSON.stringify({
          generatedAt: '2026-12-21T10:00:00.000Z',
          runs: [
            makeRecord({ harness: 'claude-code', taskId: 'h1', passed: true, taskLocalPassed: true, retryCount: 0, durationMs: 120_000 }),
            makeRecord({ harness: 'lilka-meta', taskId: 'h1', passed: true, taskLocalPassed: true, retryCount: 0, reworkCount: 1, durationMs: 140_000 }),
          ],
        }),
        'utf8',
      );

      const outDir = path.join(reportsRoot, 'history-out');
      const history = analyzeHistory(reportsRoot, config, { repeatsK: 1, excludeDir: outDir });
      expect(history.snapshots.map((s) => s.runId)).toEqual(['hard-bench-01', 'hard-bench-02']);
      expect(history.snapshots[0]?.sourceFile).toBe('combined-2-harnesses.json');
      expect(history.snapshots[0]?.totalRuns).toBe(2);
      expect(history.snapshots[1]?.sourceFile).toBe('pilot-results.json');

      const metaDelta = history.harnessDeltas.find((d) => d.harness === 'lilka-meta');
      expect(metaDelta).toMatchObject({
        firstRunId: 'hard-bench-01',
        latestRunId: 'hard-bench-02',
        firstPassAt1: 0,
        latestPassAt1: 1,
        deltaPassAt1: 1,
        deltaRetriesTotal: -6,
      });

      const { leaderboardMdPath, dashboardHtmlPath, historyJsonPath } = writeHistoryArtifacts(history, outDir);
      expect(existsSync(leaderboardMdPath)).toBe(true);
      expect(existsSync(dashboardHtmlPath)).toBe(true);
      expect(existsSync(historyJsonPath)).toBe(true);

      const md = readFileSync(leaderboardMdPath, 'utf8');
      expect(md).toContain('# Lilka Benchmark Longitudinal Leaderboard History');
      expect(md).toContain('hard-bench-01 → hard-bench-02');
      expect(md).toContain('## Per-Run Evolution Matrix');

      // Re-scanning reportsRoot after writing history artifacts into outDir skips outDir cleanly
      const rescan = analyzeHistory(reportsRoot, config, { repeatsK: 1 });
      expect(rescan.snapshots.map((s) => s.runId)).toEqual(['hard-bench-01', 'hard-bench-02']);
    } finally {
      rmSync(reportsRoot, { recursive: true, force: true });
    }
  });

  it('analyzes real repository hard-bench-02..07 snapshots cleanly and exposes disposable artifacts', () => {
    const reportsDir = path.resolve('test/benchmarks/reports');
    if (!existsSync(reportsDir)) return;

    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const history = analyzeHistory(reportsDir, config, { repeatsK: 3 });

    const runIds = history.snapshots.map((s) => s.runId);
    expect(runIds).toContain('hard-bench-02');
    expect(runIds).toContain('hard-bench-04');
    expect(runIds).toContain('hard-bench-05');
    expect(runIds).toContain('hard-bench-06');
    expect(runIds).toContain('hard-bench-07');

    const bench04 = history.snapshots.find((s) => s.runId === 'hard-bench-04');
    const meta04 = bench04?.summary.controlledSameModel.find((h) => h.harness === 'lilka-meta');
    expect(meta04?.crossTaskReuseRate).toBe(0);
    expect(meta04?.diagnostics.disposableArtifacts).toContain('.agents/tools/verification/verify_concurrency_constraints.ts');

    const bench07 = history.snapshots.find((s) => s.runId === 'hard-bench-07');
    expect(bench07?.summary.selfAuthoringRoi.metaHarness).toBe('lilka-meta');
    expect(bench07?.summary.selfAuthoringRoi.referenceKind).toBe('peer');

    const md = renderHistoryMarkdown(history);
    expect(md).toContain('hard-bench-07');
    expect(md).toContain('xychart-beta');
  });
});
