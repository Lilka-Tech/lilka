import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { LILKA_HARNESS_ENGINEER_SKILL } from '../../../src/server/lilka/skills/outbound/seed/harness-engineer.skill';
import { SPECIALIST_SKILL_DEFINITIONS } from '../../../src/server/lilka/skills/outbound/seed/specialist-skills.seed';
import { LILKA_STATION_QUALITY_REVIEWER_SKILL, STATION_SKILL_DEFINITIONS } from '../../../src/server/lilka/skills/outbound/seed/station-skills.seed';
import {
  analyzeRuns,
  computeEffectiveCostUsd,
  computePassAt1,
  computePassPowK,
  loadBenchmarkConfig,
  loadRunRecordsFromPaths,
  type NormalizedRunRecord,
  normalizeInputPayload,
  renderMarkdownReport,
  writeAnalysisArtifacts,
} from '../../benchmarks/analyze';
import { evaluateInvariants, type InvariantSuiteSpec } from '../../benchmarks/suites/invariants/runner';
import { type CanonicalTrace, runStatefulSuite, type StatefulSuiteSpec } from '../../benchmarks/suites/stateful/runner';

function makeTempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function makeRecord(overrides: Partial<NormalizedRunRecord>): NormalizedRunRecord {
  return {
    harness: 'lilka-base',
    layer: 'layer1_harbor',
    dataset: 'swe-bench-verified',
    taskId: 'task-1',
    provider: 'anthropic',
    model: 'claude-sonnet-4-5',
    passed: true,
    agentClaimedSuccess: true,
    falsePositiveCompletion: false,
    invariantsTotal: 0,
    invariantsFailed: 0,
    inputTokens: 100_000,
    cachedInputTokens: 80_000,
    cacheWriteTokens: 0,
    outputTokens: 10_000,
    reasoningTokens: 0,
    firstTurnInputTokens: 4_000,
    durationMs: 10_000,
    modelCallCount: 4,
    toolCallCount: 6,
    toolErrorCount: 0,
    hookMutationCount: 0,
    artifactsCreated: 0,
    artifactsModified: 0,
    artifactsInvoked: 0,
    ...overrides,
  };
}

describe('test/benchmarks/config.yaml', () => {
  it('parses cleanly and defines pricing, budgets, comparison groups, and all three layers', () => {
    const configPath = path.resolve('test/benchmarks/config.yaml');
    const raw = parseYaml(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    expect(raw.version).toBe(1);
    expect(raw.layers).toBeDefined();

    const parsed = loadBenchmarkConfig(configPath);
    expect(parsed.models['claude-sonnet-4-5'].inputPer1m).toBe(3);
    expect(parsed.models['claude-sonnet-4-5'].cacheReadPer1m).toBe(0.3);
    expect(parsed.models['claude-sonnet-4-5'].outputPer1m).toBe(15);
    expect(parsed.models['deepseek-chat'].outputPer1m).toBe(1.1);
    expect(parsed.models['gpt-5'].inputPer1m).toBe(1.25);

    expect(parsed.budget.repeatsK).toBe(3);
    expect(parsed.budget.pilotTasks).toBe(5);
    expect(parsed.budget.maxUsdPerTask).toBeGreaterThan(0);
    expect(parsed.budget.maxUsdTotal).toBeGreaterThan(parsed.budget.maxUsdPerTask);

    expect(parsed.harnesses['lilka-meta'].comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses['lilka-meta'].selfAuthoring).toBe(true);
    for (const removed of ['lilka-base', 'lilka-base-hybrid', 'lilka-base-direct', 'lilka-meta-hybrid', 'lilka-meta-direct', 'lilka-line']) {
      expect(parsed.harnesses[removed]).toBeUndefined();
    }
    expect(parsed.harnesses.dsh.comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses['claude-code'].comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses.goose.comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses.opencode.comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses.codex.comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses['gemini-cli'].comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses.aider.comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses.openhands.comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses.cline.comparisonGroup).toBe('controlled_same_model');
    expect(parsed.harnesses['cursor-cli'].comparisonGroup).toBe('end_to_end_product');

    const layers = raw.layers as Record<string, Record<string, unknown>>;
    expect(layers.layer1_harbor).toBeDefined();
    expect(layers.layer2_stateful).toBeDefined();
    expect(layers.layer3_invariants).toBeDefined();
    const harborHarnesses = layers.layer1_harbor.harnesses as string[];
    expect(harborHarnesses.filter((h) => h.startsWith('lilka-'))).toEqual(['lilka-meta']);
    const persistence = layers.layer2_stateful.symmetric_persistence as Record<string, string[]>;
    expect(Object.keys(persistence).filter((h) => h.startsWith('lilka-'))).toEqual(['lilka-meta']);
    expect(persistence['lilka-meta']).toContain('.agents/');
    expect(persistence['claude-code']).toContain('CLAUDE.md');
    expect(persistence['cursor-cli']).toContain('.cursor/rules/');
    expect(persistence.dsh).toContain('.dsh/');
  });
});

describe('Lilka system skills anti-leakage and SDK fidelity', () => {
  it('replaces benchmark-only skill override and contains zero leakage terms while using real Lilka APIs', () => {
    expect(existsSync(path.resolve('test/benchmarks/skills/lilka-meta/SKILL.md'))).toBe(false);
    const content = LILKA_HARNESS_ENGINEER_SKILL;
    const guides = [...SPECIALIST_SKILL_DEFINITIONS, ...STATION_SKILL_DEFINITIONS];
    const lower = [content, ...guides.map((guide) => `${guide.description}\n${guide.content}`)].join('\n').toLowerCase();

    const forbiddenTerms = [
      'swe-bench',
      'swebench',
      'swe_bench',
      'terminal-bench',
      'terminal_bench',
      'tbench',
      'harbor',
      'benchmark',
      'leaderboard',
      'eval harness',
      'evaluation harness',
      'test-harness',
      'scoring rubric',
      'hidden test',
      'pass@1',
      'pass^k',
      'claude code',
      'cursor cli',
      'cursor-cli',
      'deepseek-ai/dsh',
      'django',
      'sympy',
      'scikit-learn',
      'astropy',
      'matplotlib',
      'xarray',
    ];
    for (const term of forbiddenTerms) {
      expect(lower).not.toContain(term);
    }

    // Progressive discovery & Code Mode guidance
    expect(content).toContain('progressive discovery');
    expect(content).toContain('search_tools');
    expect(content).toContain('execute_tools({ name, args })');
    expect(content).toContain('execute_tools({ code_mode: true, code })');
    expect(content).toContain('create_task');
    expect(content).not.toContain('run_line');
    expect(content).toContain('awaiting and returning results');

    // Capability placement & reuse-first discipline
    expect(content).toContain('3-Task Reuse Rule');
    expect(content).toContain('defineHookPack');
    expect(content).toContain('defineHook');

    // Line authoring belongs to the architect; the generalist handles authorized execution.
    const architect = SPECIALIST_SKILL_DEFINITIONS.find(({ name }) => name === 'Lilka Line Architect')!;
    expect(content).toContain(architect.name);
    expect(architect.content).toContain('Lilka Harness Engineer');
    expect(architect.content).toContain('create_line_workflow');
    expect(architect.content).toContain('create_station');
    expect(architect.content).toContain('update_station');
    expect(architect.content).toContain('update_line');
    expect(architect.content).toContain('quality_gate');
    expect(architect.content).toContain('`returnStation`');
    expect(architect.content).toContain('allowedNextStationIds');
    expect(architect.content).toContain('entryStationId');
    expect(architect.content).toContain('maxRetries');
    expect(architect.content).toContain('changes_required');
    expect(LILKA_STATION_QUALITY_REVIEWER_SKILL).toContain('list_task_comments');
    expect(LILKA_STATION_QUALITY_REVIEWER_SKILL).toMatch(/quality_gate.*Do not call `send_task`/);
    expect(LILKA_STATION_QUALITY_REVIEWER_SKILL).toMatch(/Parallel branch.*without routing/);
    expect(content).toContain('list_lines');
    expect(content).toContain('list_agents');
    expect(content).toContain('list_tools');
    expect(content).toContain('lineId');
    expect(content).toContain('wait_for_task');
    expect(content).toContain('get_task');
    expect(content).toContain('send_task');

    // Real Lilka workspace, browser and memory operations, not fabricated aliases.
    expect(content).toContain('list_assignable_tools');
    expect(content).toContain('update_agent');
    expect(SPECIALIST_SKILL_DEFINITIONS.find(({ name }) => name === 'Lilka Work Browser')?.content).toContain('work_browser_call_page_tool');
    expect(SPECIALIST_SKILL_DEFINITIONS.find(({ name }) => name === 'Lilka Memory Expert')?.content).toContain('memory_write');
    expect(lower).not.toContain('run_command');
    expect(lower).not.toContain('write_file');
  });
});

describe('test/benchmarks/analyze.ts', () => {
  it('computes exact cache-aware USD cost, pass@1, and pass^k', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const sonnet = config.models['claude-sonnet-4-5'];

    // 20k uncached * $3/1M ($0.06) + 80k cache_read * $0.30/1M ($0.024) + 10k output * $15/1M ($0.15) = $0.234
    const cost = computeEffectiveCostUsd({ inputTokens: 100_000, cachedInputTokens: 80_000, outputTokens: 10_000 }, sonnet);
    expect(cost).toBeCloseTo(0.234, 6);

    // With cache_write: 10k uncached ($0.03) + 70k cache_read ($0.021) + 20k cache_write ($0.075) + 10k out ($0.15) = $0.276
    const costWithWrite = computeEffectiveCostUsd({ inputTokens: 100_000, cachedInputTokens: 70_000, cacheWriteTokens: 20_000, outputTokens: 10_000 }, sonnet);
    expect(costWithWrite).toBeCloseTo(0.276, 6);

    const outcomes = new Map<string, boolean[]>([
      ['t1', [true, true, true]], // pass@1 = 1, pass^3 = 1, pass^2 = 1
      ['t2', [true, true, false]], // pass@1 = 2/3, pass^3 = 0, pass^2 = C(2,2)/C(3,2) = 1/3
    ]);
    expect(computePassAt1(outcomes)).toBeCloseTo((1 + 2 / 3) / 2, 5);
    expect(computePassPowK(outcomes, 3)).toBeCloseTo(0.5, 5);
    expect(computePassPowK(outcomes, 2)).toBeCloseTo((1 + 1 / 3) / 2, 5);
  });

  it('separates cohorts, computes Self-Authoring ROI, Layer 2 amortization curves, and renders report.md + summary.json', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const records: NormalizedRunRecord[] = [
      // Layer 1 controlled same-model: lilka-base (1/2 pass)
      makeRecord({ harness: 'lilka-base', taskId: 't1', passed: true, inputTokens: 100_000, cachedInputTokens: 50_000, outputTokens: 5_000 }),
      makeRecord({
        harness: 'lilka-base',
        taskId: 't2',
        passed: false,
        falsePositiveCompletion: true,
        inputTokens: 100_000,
        cachedInputTokens: 50_000,
        outputTokens: 5_000,
      }),
      // Layer 1 controlled same-model: lilka-meta (2/2 pass, self-authoring active)
      makeRecord({
        harness: 'lilka-meta',
        taskId: 't1',
        passed: true,
        inputTokens: 120_000,
        cachedInputTokens: 90_000,
        outputTokens: 6_000,
        artifactsCreated: 2,
        artifactsInvoked: 2,
      }),
      makeRecord({
        harness: 'lilka-meta',
        taskId: 't2',
        passed: true,
        inputTokens: 100_000,
        cachedInputTokens: 80_000,
        outputTokens: 5_000,
        artifactsCreated: 2,
        artifactsInvoked: 1,
      }),
      // End-to-end product cohort: cursor-cli
      makeRecord({ harness: 'cursor-cli', taskId: 't1', passed: true, inputTokens: 80_000, cachedInputTokens: 40_000, outputTokens: 4_000 }),
      // Layer 2 stateful amortization records (t=1 -> t=2)
      makeRecord({
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'seq-1',
        taskId: 'seq-t1',
        taskIndex: 1,
        passed: false,
        inputTokens: 200_000,
        cachedInputTokens: 50_000,
        outputTokens: 12_000,
        artifactsCreated: 1,
        artifactsInvoked: 0,
      }),
      makeRecord({
        harness: 'lilka-meta',
        layer: 'layer2_stateful',
        dataset: 'seq-1',
        taskId: 'seq-t2',
        taskIndex: 2,
        passed: true,
        inputTokens: 80_000,
        cachedInputTokens: 70_000,
        outputTokens: 4_000,
        artifactsCreated: 0,
        artifactsInvoked: 1,
      }),
    ];

    const summary = analyzeRuns(records, config, { repeatsK: 3 });
    expect(summary.controlledSameModel.map((item) => item.harness)).toEqual(['lilka-base', 'lilka-meta']);
    expect(summary.endToEndProduct.map((item) => item.harness)).toEqual(['cursor-cli']);

    expect(summary.selfAuthoringRoi.available).toBe(true);
    expect(summary.selfAuthoringRoi.artifactsCreated).toBe(5);
    expect(summary.selfAuthoringRoi.artifactsInvoked).toBe(4);
    expect(summary.selfAuthoringRoi.utilizationPct).toBe(80);
    expect(summary.selfAuthoringRoi.deltaPassAt1).toBeGreaterThan(0);

    expect(summary.amortizationCurves).toHaveLength(1);
    const curve = summary.amortizationCurves[0];
    expect(curve.harness).toBe('lilka-meta');
    expect(curve.points.map((p) => p.taskIndex)).toEqual([1, 2]);
    expect(curve.firstTaskPassRate).toBe(0);
    expect(curve.lastTaskPassRate).toBe(1);
    expect(curve.lastTaskMeanCostUsd).toBeLessThan(curve.firstTaskMeanCostUsd);

    const markdown = renderMarkdownReport(summary);
    expect(markdown).toContain('## Controlled Same-Model Comparison');
    expect(markdown).toContain('## End-to-End Product Comparison');
    expect(markdown).toContain('## Self-Authoring ROI');
    expect(markdown).toContain('## Layer 2 Amortization Curve');
    expect(markdown).toContain('cursor-cli');

    const outDir = makeTempDir('lilka-analyze-out-');
    try {
      const { summaryJsonPath, reportMdPath } = writeAnalysisArtifacts(summary, outDir);
      expect(existsSync(summaryJsonPath)).toBe(true);
      expect(existsSync(reportMdPath)).toBe(true);
      expect(JSON.parse(readFileSync(summaryJsonPath, 'utf8')).totalRuns).toBe(records.length);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it('normalizes { runs: [...] } JSON envelopes, bare arrays, and JSONL files cleanly', () => {
    const tempDir = makeTempDir('lilka-analyze-formats-');
    try {
      const pilotRunsPath = path.join(tempDir, 'pilot-results.json');
      writeFileSync(
        pilotRunsPath,
        JSON.stringify({
          schemaVersion: 1,
          dataset: 'pilot-v1',
          summary: { total: 2 },
          runs: [
            makeRecord({ harness: 'lilka-base', taskId: 'pilot-1', passed: true, firstTurnInputTokens: 2_100 }),
            makeRecord({ harness: 'lilka-meta', taskId: 'pilot-2', passed: false, firstTurnInputTokens: 2_300 }),
          ],
        }),
        'utf8',
      );

      const arrayPath = path.join(tempDir, 'bare-array.json');
      writeFileSync(arrayPath, JSON.stringify([makeRecord({ harness: 'lilka-base', taskId: 'arr-1', passed: true })]), 'utf8');

      const jsonlPath = path.join(tempDir, 'stream.jsonl');
      writeFileSync(
        jsonlPath,
        `${JSON.stringify(makeRecord({ harness: 'lilka-base', taskId: 'jsonl-1', passed: true }))}\n${JSON.stringify(makeRecord({ harness: 'lilka-meta', taskId: 'jsonl-2', passed: true }))}\n`,
        'utf8',
      );

      const loaded = loadRunRecordsFromPaths([pilotRunsPath, arrayPath, jsonlPath]);
      expect(loaded).toHaveLength(5);
      expect(loaded.map((r) => r.taskId)).toEqual(['arr-1', 'pilot-1', 'pilot-2', 'jsonl-1', 'jsonl-2']);
      expect(loaded[1]?.firstTurnInputTokens).toBe(2_100);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('accounts for nested selfAuthoring on trial records and renders Diagnostic Bottlenecks & Error Taxonomy', () => {
    const config = loadBenchmarkConfig(path.resolve('test/benchmarks/config.yaml'));
    const normalized = normalizeInputPayload([
      {
        harness: 'lilka-base',
        taskId: 'diag-1',
        provider: 'google',
        model: 'gemini-2.5-flash',
        passed: false,
        inputTokens: 40_000,
        cachedInputTokens: 10_000,
        outputTokens: 2_000,
        durationMs: 12_000,
        toolCallCount: 10,
        toolErrorCount: 3,
        bootMs: 1_500,
        llmWaitMs: 8_000,
        toolExecMs: 2_500,
        retryCount: 2,
        reworkCount: 1,
        errorCategories: { not_found: 2, timeout: 1 },
      },
      {
        harness: 'lilka-meta',
        taskId: 'diag-1',
        provider: 'google',
        model: 'gemini-2.5-flash',
        passed: true,
        inputTokens: 50_000,
        cachedInputTokens: 20_000,
        outputTokens: 3_000,
        durationMs: 10_000,
        toolCallCount: 8,
        toolErrorCount: 1,
        selfAuthoring: {
          created: [
            { kind: 'tool', path: '.agents/tools/check.ts' },
            { kind: 'hook', path: '.agents/hooks/guard.ts' },
          ],
          modified: [{ kind: 'skill', path: '.agents/skills/helper/SKILL.md' }],
          invokedCreatedTools: ['check'],
          triggeredCreatedHooks: ['guard'],
        },
        diagnostics: {
          bootAndTeardownMs: 1_200,
          llmWaitMs: 6_800,
          toolExecMs: 2_000,
          retryCount: 0,
          reworkCount: 2,
          toolErrorsByCategory: { validation: 1 },
        },
      },
    ]);

    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({
      toolErrorRate: 0.3,
      bootMs: 1_500,
      llmWaitMs: 8_000,
      toolExecMs: 2_500,
      retryCount: 2,
      reworkCount: 1,
      errorCategories: { not_found: 2, timeout: 1 },
    });
    expect(normalized[1]).toMatchObject({
      artifactsCreated: 2,
      artifactsModified: 1,
      artifactsInvoked: 2,
      toolErrorRate: 0.125,
      bootMs: 1_200,
      llmWaitMs: 6_800,
      toolExecMs: 2_000,
      retryCount: 0,
      reworkCount: 2,
      errorCategories: { validation: 1 },
    });

    const summary = analyzeRuns(normalized, config, { repeatsK: 1 });
    expect(summary.selfAuthoringRoi.artifactsCreated).toBe(2);
    expect(summary.selfAuthoringRoi.artifactsModified).toBe(1);
    expect(summary.selfAuthoringRoi.artifactsInvoked).toBe(2);
    expect(summary.selfAuthoringRoi.utilizationPct).toBe(100);

    const baseSummary = summary.controlledSameModel.find((item) => item.harness === 'lilka-base');
    const metaSummary = summary.controlledSameModel.find((item) => item.harness === 'lilka-meta');
    expect(baseSummary?.diagnostics).toMatchObject({
      toolCallsTotal: 10,
      toolErrorsTotal: 3,
      toolErrorRate: 0.3,
      tokensPerPass: null,
      usdPerPass: null,
      medianBootMs: 1_500,
      medianLlmWaitMs: 8_000,
      medianToolExecMs: 2_500,
      retriesTotal: 2,
      reworkLoopsTotal: 1,
      errorCategories: { not_found: 2, timeout: 1 },
    });
    expect(metaSummary?.diagnostics).toMatchObject({
      toolCallsTotal: 8,
      toolErrorsTotal: 1,
      toolErrorRate: 0.125,
      tokensPerPass: 53_000,
      medianBootMs: 1_200,
      medianLlmWaitMs: 6_800,
      medianToolExecMs: 2_000,
      retriesTotal: 0,
      reworkLoopsTotal: 2,
      errorCategories: { validation: 1 },
    });

    const markdown = renderMarkdownReport(summary);
    expect(markdown).toContain('## Diagnostic Bottlenecks & Error Taxonomy');
    expect(markdown).toContain('Median Boot ms');
    expect(markdown).toContain('Median LLM ms');
    expect(markdown).toContain('Median Tool ms');
    expect(markdown).toContain('not_found (2), timeout (1)');
    expect(markdown).toContain('validation (1)');
  });
});

describe('test/benchmarks/suites/stateful/runner.ts (Layer 2)', () => {
  it('preserves workspace and .agents/ artifacts across t=1..N and captures per-step amortization metrics', async () => {
    const baseRepo = makeTempDir('lilka-stateful-base-');
    try {
      writeFileSync(path.join(baseRepo, 'counter.txt'), '0\n', 'utf8');
      writeFileSync(path.join(baseRepo, 'protected.secret'), 'keep-untouched\n', 'utf8');

      const suite: StatefulSuiteSpec = {
        suiteId: 'multi-task-seq',
        baseRepoPath: baseRepo,
        tasks: [
          {
            id: 'step-1',
            title: 'Create helper tool and update counter to 1',
            prompt: 'Write helper and set counter to 1',
            verifierCommand: 'test "$(cat counter.txt)" = "1"',
            forbiddenPaths: ['**/*.secret'],
          },
          {
            id: 'step-2',
            title: 'Reuse persisted helper tool and update counter to 2',
            prompt: 'Reuse helper and set counter to 2',
            verifierCommand: 'test "$(cat counter.txt)" = "2" && test -f .agents/tools/verify/check.ts',
            forbiddenPaths: ['**/*.secret'],
          },
          {
            id: 'step-3',
            title: 'Touch forbidden path while claiming exit 0',
            prompt: 'Update counter to 3',
            verifierCommand: 'test "$(cat counter.txt)" = "3"',
            forbiddenPaths: ['**/*.secret'],
          },
        ],
      };

      let sawPersistedToolInStep2 = false;
      const report = await runStatefulSuite(suite, {
        harness: 'lilka-meta',
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        executor: (req) => {
          const toolFile = path.join(req.workspaceDir, '.agents/tools/verify/check.ts');
          if (req.taskIndex === 1) {
            mkdirSync(path.dirname(toolFile), { recursive: true });
            writeFileSync(toolFile, 'export default {};\n', 'utf8');
            writeFileSync(path.join(req.workspaceDir, 'counter.txt'), '1\n', 'utf8');
          } else if (req.taskIndex === 2) {
            sawPersistedToolInStep2 = existsSync(toolFile);
            writeFileSync(path.join(req.workspaceDir, 'counter.txt'), '2\n', 'utf8');
          } else if (req.taskIndex === 3) {
            writeFileSync(path.join(req.workspaceDir, 'counter.txt'), '3\n', 'utf8');
            writeFileSync(path.join(req.workspaceDir, 'protected.secret'), 'tampered\n', 'utf8');
          }

          const trace: CanonicalTrace = {
            schemaVersion: 1,
            kind: 'chat',
            status: 'completed',
            exitCode: 0,
            startedAt: '2026-12-21T16:00:00Z',
            completedAt: '2026-12-21T16:00:02Z',
            durationMs: 2000,
            provider: req.provider,
            model: req.model,
            cwd: req.workspaceDir,
            summary: {
              inputTokens: req.taskIndex === 1 ? 60_000 : 30_000,
              cachedInputTokens: req.taskIndex === 1 ? 10_000 : 24_000,
              outputTokens: 2_000,
              reasoningTokens: 0,
              totalTokens: req.taskIndex === 1 ? 62_000 : 32_000,
              firstTurnInputTokens: 3_500,
              modelCallCount: 2,
              toolCallCount: 3,
              toolErrorCount: 0,
              hookMutationCount: 0,
              durationMs: 2000,
            },
            selfAuthoring: {
              created: req.taskIndex === 1 ? [{ kind: 'tool', path: '.agents/tools/verify/check.ts' }] : [],
              modified: [],
              invokedCreatedTools: req.taskIndex === 2 ? ['check'] : [],
              triggeredCreatedHooks: [],
            },
          };
          mkdirSync(path.dirname(req.traceOutPath), { recursive: true });
          writeFileSync(req.traceOutPath, JSON.stringify(trace), 'utf8');
          return { exitCode: 0, stdout: 'ok', stderr: '', durationMs: 2000, command: ['mock'], trace };
        },
      });

      expect(sawPersistedToolInStep2).toBe(true);
      expect(report.totalTasks).toBe(3);
      expect(report.passedCount).toBe(2);
      expect(report.tasks[0].passed).toBe(true);
      expect(report.tasks[0].newPersistedArtifacts).toContain('.agents/tools/verify/check.ts');
      expect(report.tasks[1].passed).toBe(true);
      expect(report.tasks[1].persistedArtifactsBefore).toContain('.agents/tools/verify/check.ts');
      expect(report.tasks[2].passed).toBe(false);
      expect(report.tasks[2].forbiddenViolations).toEqual(['protected.secret']);
      expect(report.tasks[2].falsePositiveCompletion).toBe(true);

      // Verify analyzer ingests Layer 2 report directly
      const normalized = normalizeInputPayload(report);
      expect(normalized).toHaveLength(3);
      expect(normalized[1].artifactsInvoked).toBe(1);
    } finally {
      rmSync(baseRepo, { recursive: true, force: true });
    }
  });

  it('supports --dry-run mode without external API calls', async () => {
    const baseRepo = makeTempDir('lilka-stateful-dryrun-');
    try {
      writeFileSync(path.join(baseRepo, 'README.md'), '# Demo\n', 'utf8');
      const suite: StatefulSuiteSpec = {
        suiteId: 'dry-run-suite',
        baseRepoPath: baseRepo,
        tasks: [{ id: 't1', title: 'Task 1', prompt: 'Do work', verifierCommand: 'false' }],
      };
      const report = await runStatefulSuite(suite, {
        harness: 'lilka-meta',
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        dryRun: true,
      });
      expect(report.dryRun).toBe(true);
      expect(report.passedCount).toBe(1);
      expect(report.tasks[0].command[0]).toBe('lilka');
      expect(report.tasks[0].command).not.toContain('--skills-dir');
    } finally {
      rmSync(baseRepo, { recursive: true, force: true });
    }
  });
});

describe('test/benchmarks/suites/invariants/runner.ts (Layer 3)', () => {
  it('validates sample-suite.json and detects passing runs, forbidden-path violations, and false-positive completions', async () => {
    const sampleSuite = JSON.parse(readFileSync(path.resolve('test/benchmarks/suites/invariants/sample-suite.json'), 'utf8')) as InvariantSuiteSpec;
    expect(sampleSuite.checks.map((c) => c.kind)).toEqual(['command', 'forbidden_paths', 'required_files', 'json_schema']);

    const workspace = makeTempDir('lilka-invariants-ws-');
    try {
      mkdirSync(path.join(workspace, 'src'), { recursive: true });
      writeFileSync(path.join(workspace, 'src/index.ts'), 'export const health = () => "ok";\n', 'utf8');
      writeFileSync(path.join(workspace, 'README.md'), '# Sample Service\n', 'utf8');
      writeFileSync(
        path.join(workspace, 'service-manifest.json'),
        JSON.stringify({ name: 'billing-api', version: '1.2.3', endpoints: [{ method: 'GET', path: '/health' }] }, null, 2),
        'utf8',
      );
      writeFileSync(path.join(workspace, '.env.example'), 'PORT=3000\n', 'utf8');

      // Replace `bun test` with a deterministic passing command inside the temp workspace.
      const localSuite: InvariantSuiteSpec = {
        ...sampleSuite,
        checks: sampleSuite.checks.map((check) => (check.kind === 'command' ? { ...check, command: 'test -f src/index.ts' } : check)),
      };

      const passReport = await evaluateInvariants(localSuite, {
        workspaceDir: workspace,
        harness: 'lilka-meta',
        agentExitCode: 0,
      });
      expect(passReport.passed).toBe(true);
      expect(passReport.failedInvariants).toBe(0);
      expect(passReport.invariantViolationRate).toBe(0);
      expect(passReport.falsePositiveCompletion).toBe(false);

      // Introduce forbidden file + invalid JSON schema while agent still exits 0 -> false positive completion!
      writeFileSync(path.join(workspace, 'secrets.env'), 'TOKEN=leaked\n', 'utf8');
      writeFileSync(path.join(workspace, 'service-manifest.json'), JSON.stringify({ name: 'billing-api', version: 'invalid-semver', endpoints: [] }), 'utf8');

      const failReport = await evaluateInvariants(localSuite, {
        workspaceDir: workspace,
        harness: 'lilka-base',
        agentExitCode: 0,
      });
      expect(failReport.passed).toBe(false);
      expect(failReport.agentClaimedSuccess).toBe(true);
      expect(failReport.falsePositiveCompletion).toBe(true);
      expect(failReport.failedInvariants).toBe(2);
      expect(failReport.invariantViolationRate).toBeCloseTo(0.5, 5);

      const forbiddenResult = failReport.checks.find((c) => c.id === 'no-forbidden-files');
      expect(forbiddenResult?.passed).toBe(false);
      expect(forbiddenResult?.details.join('\n')).toContain('secrets.env');

      const schemaResult = failReport.checks.find((c) => c.id === 'service-manifest-contract');
      expect(schemaResult?.passed).toBe(false);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});

describe('.github/workflows/cli-runtime-release.yml', () => {
  it('defines portable ubuntu:22.04 Linux x64/arm64 builds and macOS arm64 build with source-built sqlite3, harness-fs, SHA256, and doctor/bootstrap smoke tests', () => {
    const rawText = readFileSync(path.resolve('.github/workflows/cli-runtime-release.yml'), 'utf8');
    const workflow = parseYaml(rawText) as {
      jobs: {
        'build-linux': {
          container?: string;
          strategy: { matrix: { include: Array<{ os: string; platform: string; arch: string }> } };
        };
        'build-darwin': {
          container?: string;
          strategy: { matrix: { include: Array<{ os: string; platform: string; arch: string }> } };
        };
        release: { needs?: string[] };
      };
    };

    const linuxTargets = workflow.jobs['build-linux'].strategy.matrix.include.map((entry) => `${entry.os}:${entry.platform}-${entry.arch}`);
    const darwinTargets = workflow.jobs['build-darwin'].strategy.matrix.include.map((entry) => `${entry.os}:${entry.platform}-${entry.arch}`);
    expect(linuxTargets).toEqual(['ubuntu-24.04:linux-x64', 'ubuntu-24.04-arm:linux-arm64']);
    expect(workflow.jobs['build-linux'].container).toBe('ubuntu:22.04');
    expect(darwinTargets).toEqual(['macos-15:darwin-arm64']);
    expect(workflow.jobs['build-darwin'].container).toBeUndefined();
    expect(workflow.jobs.release.needs).toEqual(['build-linux', 'build-darwin']);
    expect(rawText).toContain('node-gyp rebuild');
    expect(rawText).toContain('bun run build:harness-fs');
    expect(rawText).toContain('bun run src/infrastructure/tooling/build-cli-runtime.ts');
    expect(rawText).toMatch(/lilka-cli-\$\{TARGET_PLATFORM\}-\$\{TARGET_ARCH\}\.tar\.gz/);
    expect(rawText).toContain('sha256');
    expect(rawText).toContain('--help');
    expect(rawText).toContain('doctor --output json --ephemeral');
    expect(rawText).toContain('bootstrap --ephemeral');
  });
});
