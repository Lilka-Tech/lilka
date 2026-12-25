import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { analyzeRuns, loadBenchmarkConfig, loadRunRecordsFromPaths } from '../analyze';
import type { BinaryProbeStatus } from './preflight';
import { buildHarborCellCommand, type CellExecutor, parseParetoCliArgs, runParetoMatrix } from './run-pareto-matrix';
import type { ParetoCheckpoint, ParetoCombinedOutput, ParetoNormalizedRunRecord } from './types';
import { resolveSuiteDescriptor } from './types';

function makeFastBinaryProbe(name: string): BinaryProbeStatus {
  return { name, available: true, path: `/usr/local/bin/${name}`, version: '1.0.0', daemonReady: name === 'docker' ? true : undefined };
}

function makeTempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

function buildTestSelfAuthoring(
  isMeta: boolean,
  idx: number,
): {
  artifactsCreated: number;
  artifactsInvoked: number;
  selfAuthoring: ParetoNormalizedRunRecord['selfAuthoring'];
} {
  if (!isMeta) return { artifactsCreated: 0, artifactsInvoked: 0, selfAuthoring: undefined };
  return {
    artifactsCreated: idx === 0 ? 2 : 0,
    artifactsInvoked: idx >= 1 ? 2 : 0,
    selfAuthoring: {
      created: idx === 0 ? ['.agents/tools/repo_gate.ts', '.agents/hooks/guard.ts'] : [],
      modified: [],
      invokedCreatedTools: idx >= 1 ? ['repo_gate'] : [],
      triggeredCreatedHooks: idx >= 1 ? ['guard'] : [],
    },
  };
}

function makeCellRecords(params: {
  tier: 'weak' | 'workhorse' | 'frontier';
  model: string;
  harness: string;
  repeat: number;
  cellId: string;
  costPerTask: number;
  passPattern: boolean[];
}): ParetoNormalizedRunRecord[] {
  const isMeta = params.harness.includes('meta');
  return params.passPattern.map((passed, idx) => {
    const sa = buildTestSelfAuthoring(isMeta, idx);
    return {
      tier: params.tier,
      cellId: params.cellId,
      harness: params.harness,
      layer: 'layer2_stateful',
      dataset: 'hard-stateful',
      taskId: `h${idx + 1}`,
      taskIndex: idx + 1,
      repeatIndex: params.repeat,
      provider: 'google',
      model: params.model,
      passed,
      localPassed: passed,
      agentClaimedSuccess: true,
      falsePositiveCompletion: !passed,
      invariantsTotal: 2,
      invariantsFailed: passed ? 0 : 1,
      inputTokens: 150_000,
      cachedInputTokens: 90_000,
      cacheWriteTokens: 0,
      outputTokens: 12_000,
      reasoningTokens: 0,
      firstTurnInputTokens: 4_500,
      durationMs: 30_000,
      modelCallCount: 4,
      toolCallCount: 6,
      toolErrorCount: passed ? 0 : 1,
      hookMutationCount: 0,
      artifactsModified: 0,
      costUsdOverride: params.costPerTask,
      ...sa,
    };
  });
}

describe('Pareto matrix runner — CLI flags & --dry-run plan generation', () => {
  it('parses CLI flags cleanly including default harnesses and --force-rerun', () => {
    const defaults = parseParetoCliArgs([]);
    expect(defaults.harnesses).toEqual(['lilka-meta', 'claude-code', 'goose', 'opencode', 'codex', 'gemini-cli']);
    expect(defaults.forceRerun).toBe(false);

    const parsed = parseParetoCliArgs([
      '--suite',
      'hard-stateful-v2',
      '--tiers',
      'weak,workhorse',
      '--harnesses',
      'lilka-meta,claude-code',
      '--repeats',
      '3',
      '--max-usd',
      '12.5',
      '--max-usd-per-cell',
      '4',
      '--models',
      'weak=gemini-2.5-flash-lite',
      '--force-rerun',
      '--dry-run',
      '--out',
      '/tmp/pareto-test-out',
    ]);
    expect(parsed.suite).toBe('hard-stateful-v2');
    expect(parsed.tiers).toEqual(['weak', 'workhorse']);
    expect(parsed.harnesses).toEqual(['lilka-meta', 'claude-code']);
    expect(parsed.repeats).toBe(3);
    expect(parsed.budget.maxUsdTotal).toBe(12.5);
    expect(parsed.budget.maxUsdPerCell).toBe(4);
    expect(parsed.modelOverrides).toEqual({ weak: 'gemini-2.5-flash-lite' });
    expect(parsed.forceRerun).toBe(true);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.outDir).toBe(path.resolve('/tmp/pareto-test-out'));
  });

  it('generates a dry-run plan without invoking the cell executor', async () => {
    const outDir = makeTempDir('pareto-dry-');
    let executorCalls = 0;
    try {
      const config = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'weak,workhorse',
        '--harnesses',
        'lilka-meta,claude-code',
        '--repeats',
        '2',
        '--max-usd',
        '20',
        '--dry-run',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);

      const result = await runParetoMatrix(config, {
        logger: () => {},
        probeBinaryImpl: makeFastBinaryProbe,
        executor: async () => {
          executorCalls += 1;
          return { records: [] };
        },
      });

      expect(result.mode).toBe('dry_run');
      expect(executorCalls).toBe(0);
      expect(result.dryRunPlanPath && existsSync(result.dryRunPlanPath)).toBe(true);
      const plan = JSON.parse(readFileSync(result.dryRunPlanPath!, 'utf8')) as { costEstimate: { cellCount: number } };
      expect(plan.costEstimate.cellCount).toBe(8); // 2 tiers * 2 harnesses * 2 repeats
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});

describe('Pareto matrix runner — Budget guard abort & Checkpoint/Resume idempotency', () => {
  it('halts cleanly when spentUsd + estimatedNextCell exceeds maxUsdTotal and still emits combined JSON + thesis report', async () => {
    const outDir = makeTempDir('pareto-budget-');
    const baselinesDir = makeTempDir('pareto-empty-baselines-');
    const executedCells: string[] = [];
    try {
      const config = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'weak,workhorse,frontier',
        '--harnesses',
        'claude-code,lilka-meta',
        '--repeats',
        '1',
        '--max-usd',
        '1.2',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);

      const executor: CellExecutor = async ({ cell }) => {
        executedCells.push(cell.cellId);
        // Each weak cell costs $0.15 actual; workhorse estimated is ~$0.8376 -> 1st workhorse fits (0.30 + 0.8376 = 1.1376 <= 1.2),
        // after 1st workhorse spends $0.80 -> spent=$1.10, next cell estimated $0.8376 -> 1.10 + 0.8376 > 1.2 -> HALT!
        const perTask = cell.tier === 'weak' ? 0.025 : 0.133333;
        return {
          records: makeCellRecords({
            tier: cell.tier,
            model: cell.model,
            harness: cell.harness,
            repeat: cell.repeat,
            cellId: cell.cellId,
            costPerTask: perTask,
            passPattern: [true, true, true, false, true, true],
          }),
        };
      };

      const result = await runParetoMatrix(config, { executor, baselinesDir, logger: () => {}, probeBinaryImpl: makeFastBinaryProbe });
      expect(result.mode).toBe('executed');
      expect(result.checkpoint?.haltedByBudget).toBe(true);
      expect(executedCells.length).toBe(3); // 2 weak + 1 workhorse, then halted before 2nd workhorse & frontier
      expect(result.checkpoint?.cells.filter((c) => c.status === 'completed').length).toBe(3);
      expect(result.checkpoint?.cells.filter((c) => c.status === 'skipped_budget').length).toBe(3);
      expect(result.combinedPath && existsSync(result.combinedPath)).toBe(true);
      expect(result.reportPath && existsSync(result.reportPath)).toBe(true);

      // Verify pareto-combined.json is natively compatible with test/benchmarks/analyze.ts
      const benchConfig = loadBenchmarkConfig('test/benchmarks/config.yaml');
      const loadedByAnalyze = loadRunRecordsFromPaths([result.combinedPath!]);
      expect(loadedByAnalyze.length).toBe(18); // 3 cells * 6 tasks
      const summary = analyzeRuns(loadedByAnalyze, benchConfig, { repeatsK: 1 });
      expect(summary.totalRuns).toBe(18);
      expect(summary.controlledSameModel.length).toBe(2);

      // Verify thesis report contains required sections
      const reportMd = readFileSync(result.reportPath!, 'utf8');
      expect(reportMd).toContain('## Model Tier × Harness Matrix');
      expect(reportMd).toContain('Wilson 95% CI');
      expect(reportMd).toContain('## Pareto Frontier');
      expect(reportMd).toContain('```mermaid\nxychart-beta');
      expect(reportMd).toContain('## Thesis Verdict');
      expect(reportMd).toContain('Same-Model Dominance');
      expect(reportMd).toContain('Pareto Frontier Win');
      expect(reportMd).toContain('Layer 2 Compounding');
      expect(reportMd).toContain('HALTED BY BUDGET GUARD');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
      rmSync(baselinesDir, { recursive: true, force: true });
    }
  });

  it('resumes idempotently from checkpoint.json without re-running completed cells', async () => {
    const outDir = makeTempDir('pareto-resume-');
    const baselinesDir = makeTempDir('pareto-resume-baselines-');
    const executedInPass1: string[] = [];
    const executedInPass2: string[] = [];
    try {
      // Pass 1: budget allows only 2 weak cells (~$0.141 each) out of 4 cells (weak + workhorse)
      const pass1Config = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'weak,workhorse',
        '--harnesses',
        'claude-code,lilka-meta',
        '--repeats',
        '1',
        '--max-usd',
        '0.5',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);

      const pass1Executor: CellExecutor = async ({ cell }) => {
        executedInPass1.push(cell.cellId);
        return {
          records: makeCellRecords({
            tier: cell.tier,
            model: cell.model,
            harness: cell.harness,
            repeat: cell.repeat,
            cellId: cell.cellId,
            costPerTask: cell.tier === 'weak' ? 0.02 : 0.12,
            passPattern: cell.harness.includes('meta') ? [true, true, true, true, true, false] : [true, true, false, false, true, false],
          }),
        };
      };

      const res1 = await runParetoMatrix(pass1Config, { executor: pass1Executor, baselinesDir, logger: () => {}, probeBinaryImpl: makeFastBinaryProbe });
      expect(executedInPass1.length).toBe(2);
      expect(res1.checkpoint?.haltedByBudget).toBe(true);

      // Pass 2: raise --max-usd to 5.0 and pass --resume -> executes ONLY the 2 remaining workhorse cells!
      const pass2Config = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'weak,workhorse',
        '--harnesses',
        'claude-code,lilka-meta',
        '--repeats',
        '1',
        '--max-usd',
        '5.0',
        '--resume',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);

      const pass2Executor: CellExecutor = async ({ cell }) => {
        executedInPass2.push(cell.cellId);
        return {
          records: makeCellRecords({
            tier: cell.tier,
            model: cell.model,
            harness: cell.harness,
            repeat: cell.repeat,
            cellId: cell.cellId,
            costPerTask: 0.12,
            passPattern: cell.harness.includes('meta') ? [true, true, true, true, true, true] : [true, true, true, false, true, false],
          }),
        };
      };

      const res2 = await runParetoMatrix(pass2Config, { executor: pass2Executor, baselinesDir, logger: () => {}, probeBinaryImpl: makeFastBinaryProbe });
      expect(executedInPass2.length).toBe(2);
      expect(executedInPass2.every((id) => id.startsWith('workhorse::'))).toBe(true);
      expect(res2.checkpoint?.haltedByBudget).toBe(false);
      expect(res2.checkpoint?.cells.every((c) => c.status === 'completed')).toBe(true);

      // Pass 3: another --resume is a complete no-op (0 cells executed)
      let pass3Calls = 0;
      const res3 = await runParetoMatrix(pass2Config, {
        baselinesDir,
        probeBinaryImpl: makeFastBinaryProbe,
        executor: async () => {
          pass3Calls += 1;
          return { records: [] };
        },
        logger: () => {},
      });
      expect(pass3Calls).toBe(0);

      const finalCheckpoint = JSON.parse(readFileSync(res3.checkpointPath!, 'utf8')) as ParetoCheckpoint;
      expect(finalCheckpoint.cells.length).toBe(4);
      const combined = JSON.parse(readFileSync(res3.combinedPath!, 'utf8')) as ParetoCombinedOutput;
      expect(combined.runs.length).toBe(24); // 4 cells * 6 tasks
      expect(combined.budget.haltedByBudget).toBe(false);
      expect(combined.budget.spentUsd).toBeCloseTo(2 * 6 * 0.02 + 2 * 6 * 0.12, 4);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
      rmSync(baselinesDir, { recursive: true, force: true });
    }
  });

  it('skips cells exceeding maxUsdPerCell without halting remaining cheaper cells', async () => {
    const outDir = makeTempDir('pareto-per-cell-');
    const baselinesDir = makeTempDir('pareto-per-cell-baselines-');
    const executed: string[] = [];
    try {
      const config = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'frontier,weak',
        '--harnesses',
        'lilka-meta',
        '--repeats',
        '1',
        '--max-usd',
        '10',
        '--max-usd-per-cell',
        '1.0',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);
      const result = await runParetoMatrix(config, {
        baselinesDir,
        logger: () => {},
        probeBinaryImpl: makeFastBinaryProbe,
        executor: async ({ cell }) => {
          executed.push(cell.cellId);
          return {
            records: makeCellRecords({
              tier: cell.tier,
              model: cell.model,
              harness: cell.harness,
              repeat: cell.repeat,
              cellId: cell.cellId,
              costPerTask: 0.02,
              passPattern: [true, true, true, true, true, true],
            }),
          };
        },
      });
      expect(executed).toEqual(['weak::gemini-3.5-flash-lite::lilka-meta::r1']);
      expect(result.checkpoint?.haltedByBudget).toBe(false);
      expect(result.checkpoint?.cells.find((c) => c.tier === 'frontier')?.status).toBe('skipped_budget');
      expect(result.checkpoint?.cells.find((c) => c.tier === 'weak')?.status).toBe('completed');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
      rmSync(baselinesDir, { recursive: true, force: true });
    }
  });
});

describe('Pareto matrix runner — Baseline Cache integration & --force-rerun', () => {
  function writeBaselineFile(baselinesDir: string, suiteId: string, model: string, harness: string, runs: ParetoNormalizedRunRecord[]): string {
    const filePath = path.join(baselinesDir, suiteId, model, `${harness}.json`);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify({ schemaVersion: 1, suiteId, model, harness, generatedAt: '2026-12-22T00:00:00.000Z', runs }, null, 2), 'utf8');
    return filePath;
  }

  it('loads cached peer baselines at $0 incremental spend, always runs lilka-meta fresh, and falls back on insufficient cached tasks', async () => {
    const outDir = makeTempDir('pareto-cache-hit-');
    const baselinesDir = makeTempDir('pareto-cache-store-');
    const executedCells: string[] = [];
    try {
      const workModel = 'gemini-3-flash-preview';
      const frontModel = 'gemini-3.1-pro-preview';

      // Cached peer baselines with 6 tasks (full hard-stateful)
      writeBaselineFile(
        baselinesDir,
        'hard-stateful',
        workModel,
        'claude-code',
        makeCellRecords({
          tier: 'workhorse',
          model: workModel,
          harness: 'claude-code',
          repeat: 1,
          cellId: `workhorse::${workModel}::claude-code::r1`,
          costPerTask: 0.15,
          passPattern: [true, true, true, false, false, false],
        }),
      );
      writeBaselineFile(
        baselinesDir,
        'hard-stateful',
        frontModel,
        'claude-code',
        makeCellRecords({
          tier: 'frontier',
          model: frontModel,
          harness: 'claude-code',
          repeat: 1,
          cellId: `frontier::${frontModel}::claude-code::r1`,
          costPerTask: 0.9,
          passPattern: [true, true, true, true, true, false],
        }),
      );
      // Partial baseline cache for goose (only 2 tasks < 4 maxTasks -> must miss and execute fresh!)
      writeBaselineFile(
        baselinesDir,
        'hard-stateful',
        workModel,
        'goose',
        makeCellRecords({
          tier: 'workhorse',
          model: workModel,
          harness: 'goose',
          repeat: 1,
          cellId: `workhorse::${workModel}::goose::r1`,
          costPerTask: 0.12,
          passPattern: [true, false],
        }),
      );
      // Even if a lilka-meta baseline file exists on disk, lilka-meta MUST ALWAYS execute fresh!
      writeBaselineFile(
        baselinesDir,
        'hard-stateful',
        workModel,
        'lilka-meta',
        makeCellRecords({
          tier: 'workhorse',
          model: workModel,
          harness: 'lilka-meta',
          repeat: 1,
          cellId: `workhorse::${workModel}::lilka-meta::r1`,
          costPerTask: 0.1,
          passPattern: [false, false, false, false, false, false],
        }),
      );

      const config = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'workhorse,frontier',
        '--harnesses',
        'lilka-meta,claude-code,goose',
        '--max-tasks',
        '4',
        '--repeats',
        '1',
        '--max-usd',
        '10',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);

      const result = await runParetoMatrix(config, {
        baselinesDir,
        logger: () => {},
        probeBinaryImpl: makeFastBinaryProbe,
        executor: async ({ cell }) => {
          executedCells.push(cell.cellId);
          return {
            records: makeCellRecords({
              tier: cell.tier,
              model: cell.model,
              harness: cell.harness,
              repeat: cell.repeat,
              cellId: cell.cellId,
              costPerTask: cell.harness === 'lilka-meta' ? 0.1 : 0.14,
              passPattern: cell.harness === 'lilka-meta' ? [true, true, true, true] : [true, true, false, false],
            }),
          };
        },
      });

      // claude-code on workhorse & frontier hit cache; lilka-meta (both tiers) + goose (partial cache / missing on frontier) executed fresh!
      expect(executedCells).not.toContain(`workhorse::${workModel}::claude-code::r1`);
      expect(executedCells).not.toContain(`frontier::${frontModel}::claude-code::r1`);
      expect(executedCells).toContain(`workhorse::${workModel}::lilka-meta::r1`);
      expect(executedCells).toContain(`workhorse::${workModel}::goose::r1`);

      const cachedWorkClaude = result.checkpoint?.cells.find((c) => c.tier === 'workhorse' && c.harness === 'claude-code');
      const cachedFrontClaude = result.checkpoint?.cells.find((c) => c.tier === 'frontier' && c.harness === 'claude-code');
      expect(cachedWorkClaude?.fromBaselineCache).toBe(true);
      expect(cachedWorkClaude?.actualCostUsd).toBe(0);
      expect(cachedWorkClaude?.runCount).toBe(4); // Sliced cleanly to --max-tasks 4
      expect(cachedFrontClaude?.fromBaselineCache).toBe(true);
      expect(cachedFrontClaude?.actualCostUsd).toBe(0);
      expect(cachedFrontClaude?.runCount).toBe(4);

      const combined = JSON.parse(readFileSync(result.combinedPath!, 'utf8')) as ParetoCombinedOutput;
      // Incremental spend ONLY includes the 4 fresh cells (2x lilka-meta @ $0.40 + 2x goose @ $0.56 = $1.92), NOT cached claude-code!
      expect(combined.budget.spentUsd).toBeCloseTo(1.92, 4);
      expect(combined.runs.length).toBe(24); // 6 cells * 4 tasks

      const reportMd = readFileSync(result.reportPath!, 'utf8');
      expect(reportMd).toContain('Frontier Parity %');
      expect(reportMd).toContain('Peer Ref');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
      rmSync(baselinesDir, { recursive: true, force: true });
    }
  });

  it('bypasses baseline cache when --force-rerun is passed', async () => {
    const outDir = makeTempDir('pareto-force-rerun-');
    const baselinesDir = makeTempDir('pareto-force-store-');
    const executedCells: string[] = [];
    try {
      const workModel = 'gemini-3-flash-preview';
      writeBaselineFile(
        baselinesDir,
        'hard-stateful',
        workModel,
        'claude-code',
        makeCellRecords({
          tier: 'workhorse',
          model: workModel,
          harness: 'claude-code',
          repeat: 1,
          cellId: `workhorse::${workModel}::claude-code::r1`,
          costPerTask: 0.15,
          passPattern: [true, true, true, true, true, true],
        }),
      );

      const config = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'workhorse',
        '--harnesses',
        'claude-code',
        '--repeats',
        '1',
        '--max-usd',
        '5',
        '--force-rerun',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);

      const result = await runParetoMatrix(config, {
        baselinesDir,
        logger: () => {},
        probeBinaryImpl: makeFastBinaryProbe,
        executor: async ({ cell }) => {
          executedCells.push(cell.cellId);
          return {
            records: makeCellRecords({
              tier: cell.tier,
              model: cell.model,
              harness: cell.harness,
              repeat: cell.repeat,
              cellId: cell.cellId,
              costPerTask: 0.11,
              passPattern: [true, true, true, false, false, false],
            }),
          };
        },
      });

      expect(executedCells).toEqual([`workhorse::${workModel}::claude-code::r1`]);
      expect(result.checkpoint?.cells[0].fromBaselineCache).toBe(false);
      expect(result.checkpoint?.spentUsd).toBeCloseTo(0.66, 4);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
      rmSync(baselinesDir, { recursive: true, force: true });
    }
  });

  it('supports --max-usd 0, --no-budget-limit, and --timeout-ms 0 without halting on budget and forwards timeout/budget flags into Harbor cell commands', async () => {
    const outDir = makeTempDir('pareto-uncapped-');
    const baselinesDir = makeTempDir('pareto-uncapped-baselines-');
    const executedCells: string[] = [];
    try {
      const zeroBudgetConfig = parseParetoCliArgs([
        '--suite',
        'hard-stateful',
        '--tiers',
        'weak,frontier',
        '--harnesses',
        'lilka-meta',
        '--repeats',
        '1',
        '--max-usd',
        '0',
        '--timeout-ms',
        '0',
        '--skip-live-probe',
        '--out',
        outDir,
      ]);
      expect(zeroBudgetConfig.budget.maxUsdTotal).toBe(0);
      expect(zeroBudgetConfig.budget.maxUsdPerCell).toBe(0);
      expect(zeroBudgetConfig.timeoutMs).toBe(0);

      const noLimitConfig = parseParetoCliArgs(['--no-budget-limit', '--timeout-ms', '0']);
      expect(noLimitConfig.budget.maxUsdTotal).toBe(0);
      expect(noLimitConfig.budget.maxUsdPerCell).toBe(0);
      expect(noLimitConfig.timeoutMs).toBe(0);

      const result = await runParetoMatrix(zeroBudgetConfig, {
        baselinesDir,
        logger: () => {},
        probeBinaryImpl: makeFastBinaryProbe,
        executor: async ({ cell }) => {
          executedCells.push(cell.cellId);
          return {
            records: makeCellRecords({
              tier: cell.tier,
              model: cell.model,
              harness: cell.harness,
              repeat: cell.repeat,
              cellId: cell.cellId,
              costPerTask: 25.0,
              passPattern: [true, true, true, true, true, true],
            }),
          };
        },
      });

      expect(executedCells).toHaveLength(2);
      expect(result.checkpoint?.haltedByBudget).toBe(false);
      expect(result.checkpoint?.cells.every((cell) => cell.status === 'completed')).toBe(true);

      const harborCmd = buildHarborCellCommand({
        cell: result.checkpoint!.cells[0],
        descriptor: resolveSuiteDescriptor('harbor:terminal-bench-2.0-hard'),
        config: zeroBudgetConfig,
        harborRunnerPath: '/repo/test/benchmarks/harbor/run-harbor-suite.ts',
        jobsDir: '/tmp/jobs',
        reportFile: '/tmp/report.json',
      });
      expect(harborCmd).toContain('--timeout-ms');
      expect(harborCmd[harborCmd.indexOf('--timeout-ms') + 1]).toBe('0');
      expect(harborCmd).toContain('--max-usd-total');
      expect(harborCmd[harborCmd.indexOf('--max-usd-total') + 1]).toBe('0');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
      rmSync(baselinesDir, { recursive: true, force: true });
    }
  });
});
