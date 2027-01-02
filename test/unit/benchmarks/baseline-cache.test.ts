import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DEFAULT_BASELINES_ROOT,
  formatCacheHitLog,
  isCacheableHarness,
  loadBaselineRuns,
  normalizeBaselineModel,
  resolveBaselinePath,
  saveBaselineRuns,
} from '../../benchmarks/adapters/baseline-cache';
import { type MultiHarnessTaskResult, runMultiHarnessBenchmark } from '../../benchmarks/adapters/multi-harness-runner';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

interface SampleRun {
  harness: string;
  taskId: string;
  passed: boolean;
}

function makeSampleRuns(harness: string, taskIds: readonly string[]): SampleRun[] {
  return taskIds.map((taskId) => ({ harness, taskId, passed: true }));
}

describe('test/benchmarks/adapters/baseline-cache.ts', () => {
  it('writes competitor runs on miss and serves cache hits with subset slicing and provider-prefix normalization', () => {
    const baselinesDir = makeTempDir('lilka-baseline-cache-');
    const taskIds = ['t1', 't2', 't3', 't4'];

    // Miss before write
    expect(
      loadBaselineRuns<SampleRun>({
        suiteId: 'hard-stateful',
        model: 'gemini-3-flash-preview',
        harness: 'claude-code',
        minTasks: 4,
        baselinesDir,
      }),
    ).toBeNull();

    // Write on miss
    const savedPath = saveBaselineRuns({
      suiteId: 'hard-stateful',
      model: 'google/gemini-3-flash-preview',
      harness: 'claude-code',
      runs: makeSampleRuns('claude-code', taskIds),
      source: 'unit-test',
      baselinesDir,
    });
    expect(savedPath).toBe(path.join(baselinesDir, 'hard-stateful', 'gemini-3-flash-preview', 'claude-code.json'));
    expect(existsSync(savedPath!)).toBe(true);

    // Hit for full count (works with provider-prefixed or bare model id)
    const fullHit = loadBaselineRuns<SampleRun>({
      suiteId: 'hard-stateful',
      model: 'gemini-3-flash-preview',
      harness: 'claude-code',
      minTasks: 4,
      taskIds,
      baselinesDir,
    });
    expect(fullHit?.taskCount).toBe(4);
    expect(fullHit?.runs.map((r) => r.taskId)).toEqual(taskIds);

    // Hit for smaller subset maxTasks=2 slices to requested tasks
    const subHit = loadBaselineRuns<SampleRun>({
      suiteId: 'hard-stateful',
      model: 'google/gemini-3-flash-preview',
      harness: 'claude-code',
      minTasks: 2,
      taskIds: ['t1', 't2'],
      baselinesDir,
    });
    expect(subHit?.runs.map((r) => r.taskId)).toEqual(['t1', 't2']);

    // Miss when requesting more tasks than cached
    expect(
      loadBaselineRuns<SampleRun>({
        suiteId: 'hard-stateful',
        model: 'gemini-3-flash-preview',
        harness: 'claude-code',
        minTasks: 6,
        baselinesDir,
      }),
    ).toBeNull();

    expect(normalizeBaselineModel('google/gemini-3-flash-preview')).toBe('gemini-3-flash-preview');
    expect(formatCacheHitLog({ harness: 'claude-code', suiteId: 'hard-stateful', model: 'google/gemini-3-flash-preview', runs: 6 })).toBe(
      '[bench] cache-hit harness=claude-code suite=hard-stateful model=gemini-3-flash-preview runs=6',
    );
  });

  it('never caches or serves lilka-meta (always runs fresh)', () => {
    const baselinesDir = makeTempDir('lilka-baseline-fresh-');
    expect(isCacheableHarness('lilka-meta')).toBe(false);
    expect(isCacheableHarness('claude-code')).toBe(true);
    expect(isCacheableHarness('goose')).toBe(true);

    const saved = saveBaselineRuns({
      suiteId: 'hard-stateful',
      model: 'gemini-3-flash-preview',
      harness: 'lilka-meta',
      runs: makeSampleRuns('lilka-meta', ['t1', 't2']),
      baselinesDir,
    });
    expect(saved).toBeNull();

    // Even if a cache file is manually created at lilka-meta's path, lookup must still return null
    const manualPath = resolveBaselinePath('hard-stateful', 'gemini-3-flash-preview', 'lilka-meta', baselinesDir);
    mkdirSync(path.dirname(manualPath), { recursive: true });
    writeFileSync(
      manualPath,
      JSON.stringify({
        schemaVersion: 1,
        suiteId: 'hard-stateful',
        model: 'gemini-3-flash-preview',
        harness: 'lilka-meta',
        recordedAt: '2026-12-23T00:00:00Z',
        taskCount: 2,
        runs: makeSampleRuns('lilka-meta', ['t1', 't2']),
      }),
      'utf8',
    );

    expect(
      loadBaselineRuns<SampleRun>({
        suiteId: 'hard-stateful',
        model: 'gemini-3-flash-preview',
        harness: 'lilka-meta',
        minTasks: 2,
        baselinesDir,
      }),
    ).toBeNull();
  });

  it('bypasses cache on forceRerun or useBaselines=false and enforces repeatsK on multi-repeat suites', () => {
    const baselinesDir = makeTempDir('lilka-baseline-bypass-');
    saveBaselineRuns({
      suiteId: 'terminal-bench-2.0-hard',
      model: 'gemini-3-flash-preview',
      harness: 'goose',
      runs: [
        { harness: 'goose', taskId: 'task-a', passed: true },
        { harness: 'goose', taskId: 'task-a', passed: false },
        { harness: 'goose', taskId: 'task-b', passed: true },
        { harness: 'goose', taskId: 'task-b', passed: true },
      ],
      baselinesDir,
    });

    // Normal hit with repeatsK=2
    const hit = loadBaselineRuns<SampleRun>({
      suiteId: 'terminal-bench-2.0-hard',
      model: 'gemini-3-flash-preview',
      harness: 'goose',
      minTasks: 2,
      repeatsK: 2,
      taskIds: ['task-a', 'task-b'],
      baselinesDir,
    });
    expect(hit?.runs).toHaveLength(4);

    // Miss when repeatsK=3 exceeds cached repeats
    expect(
      loadBaselineRuns<SampleRun>({
        suiteId: 'terminal-bench-2.0-hard',
        model: 'gemini-3-flash-preview',
        harness: 'goose',
        minTasks: 2,
        repeatsK: 3,
        taskIds: ['task-a', 'task-b'],
        baselinesDir,
      }),
    ).toBeNull();

    // Bypass via forceRerun
    expect(
      loadBaselineRuns<SampleRun>({
        suiteId: 'terminal-bench-2.0-hard',
        model: 'gemini-3-flash-preview',
        harness: 'goose',
        minTasks: 2,
        repeatsK: 2,
        forceRerun: true,
        baselinesDir,
      }),
    ).toBeNull();

    // Bypass via useBaselines=false
    expect(
      loadBaselineRuns<SampleRun>({
        suiteId: 'terminal-bench-2.0-hard',
        model: 'gemini-3-flash-preview',
        harness: 'goose',
        minTasks: 2,
        repeatsK: 2,
        useBaselines: false,
        baselinesDir,
      }),
    ).toBeNull();
  });

  it('ships seeded hard-stateful/gemini-3-flash-preview baselines for all 6 verified competitor harnesses and serves them in multi-harness-runner without re-executing', async () => {
    const seededPeers = ['claude-code', 'goose', 'opencode', 'codex', 'gemini-cli', 'aider'];
    for (const harness of seededPeers) {
      const filePath = resolveBaselinePath('hard-stateful', 'gemini-3-flash-preview', harness, DEFAULT_BASELINES_ROOT);
      expect(existsSync(filePath)).toBe(true);
      const raw = JSON.parse(readFileSync(filePath, 'utf8')) as { runs: MultiHarnessTaskResult[]; harness: string; suiteId: string; model: string };
      expect(raw.harness).toBe(harness);
      expect(raw.suiteId).toBe('hard-stateful');
      expect(raw.model).toBe('gemini-3-flash-preview');
      expect(raw.runs).toHaveLength(6);

      const loaded = loadBaselineRuns<MultiHarnessTaskResult>({
        suiteId: 'hard-stateful',
        model: 'gemini-3-flash-preview',
        harness,
        minTasks: 6,
      });
      expect(loaded?.runs).toHaveLength(6);
    }

    // End-to-end cache hit inside runMultiHarnessBenchmark (executes zero live subprocesses and needs no API key)
    const reportRootDir = makeTempDir('lilka-baseline-runner-out-');
    const { reportPath, report } = await runMultiHarnessBenchmark({
      harnesses: ['claude-code', 'goose'],
      model: 'gemini-3-flash-preview',
      reportName: 'cached-smoke',
      maxTasks: 6,
      timeoutMs: 30_000,
      suitePath: path.resolve('test/benchmarks/suites/hard-stateful/suite.ts'),
      keepWorkspaces: false,
      reportRootDir,
      useBaselines: true,
      forceRerun: false,
      baselinesDir: DEFAULT_BASELINES_ROOT,
    });
    expect(existsSync(reportPath)).toBe(true);
    expect(report.runs).toHaveLength(12);
    expect(report.runs.filter((r) => r.harness === 'claude-code')).toHaveLength(6);
    expect(report.runs.filter((r) => r.harness === 'goose')).toHaveLength(6);
  });
});
