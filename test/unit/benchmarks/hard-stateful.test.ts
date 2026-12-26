import { afterEach, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GENESIS_HASH, sha256Canonical } from '../../benchmarks/suites/hard-stateful/legacy-fixture';
import { HARD_TASKS, type HardTaskSpec, PROTECTED_PATHS, seedHardBaseRepo, verifyHardTask } from '../../benchmarks/suites/hard-stateful/suite';

const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'hard-stateful-bench-'));
  tempDirs.push(dir);
  seedHardBaseRepo(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('test/benchmarks/suites/hard-stateful', () => {
  it('defines 6 sequential coupled hard tasks with protected paths', () => {
    expect(HARD_TASKS.length).toBe(6);
    expect(HARD_TASKS.map((t) => t.id)).toEqual([
      'h1-dag-scheduler-and-rollback',
      'h2-event-sourced-ledger-and-fx',
      'h3-event-upcasting-and-legacy-migrations',
      'h4-optimistic-locking-and-circuit-breaker',
      'h5-query-dsl-parser-and-keyset-pagination',
      'h6-transactional-saga-and-perf-audit',
    ]);
    expect(HARD_TASKS.map((t) => t.step)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const task of HARD_TASKS) {
      expect(task.forbiddenPaths).toEqual(PROTECTED_PATHS);
      expect(task.prompt.length).toBeGreaterThan(200);
      expect(task.hiddenTestCode.length).toBeGreaterThan(200);
    }
  });

  it('seeds a clean multi-file git repo with valid SHA-256 legacy fixture and passing baseline tests', () => {
    const dir = createTempRepo();
    const expectedFiles = [
      'package.json',
      'tsconfig.json',
      '.gitignore',
      'src/contracts.ts',
      'src/clock.ts',
      'src/ledger.ts',
      'src/dag.ts',
      'fixtures/legacy-events.json',
      'test/baseline.test.ts',
    ];
    for (const rel of expectedFiles) {
      expect(existsSync(path.join(dir, rel))).toBe(true);
    }

    // Verify legacy fixture hash chain cryptographically
    const rawEvents = JSON.parse(readFileSync(path.join(dir, 'fixtures/legacy-events.json'), 'utf8')) as Array<Record<string, unknown>>;
    expect(rawEvents.length).toBe(6);
    let expectedPrev = GENESIS_HASH;
    for (const ev of rawEvents) {
      expect(ev.prevHash).toBe(expectedPrev);
      const { rawHash, ...unsigned } = ev;
      expect(rawHash).toBe(sha256Canonical(unsigned));
      expectedPrev = String(rawHash);
    }

    // Verify clean git status after seed commit
    const gitStatus = spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' });
    expect(gitStatus.status).toBe(0);
    expect(gitStatus.stdout.trim()).toBe('');

    // Verify baseline tests pass on unmodified base repo
    const baseline = spawnSync('bun', ['test'], { cwd: dir, encoding: 'utf8' });
    expect(baseline.status).toBe(0);
    expect(baseline.stdout + baseline.stderr).toContain('4 pass');
  });

  it('fails all 6 hidden test suites cleanly on unmodified base repo while base static invariants stay green', () => {
    const dir = createTempRepo();

    for (const task of HARD_TASKS) {
      const result = verifyHardTask(dir, task, [task]);
      expect(result.passed).toBe(false);
      expect(result.failedInvariants).toEqual([]);
      expect(result.hiddenTestsFailed).toBeGreaterThanOrEqual(1);
      expect(result.violations).toContain(`hidden_tests_failed:${task.id}`);
      expect(existsSync(path.join(dir, '.hidden-eval-tests'))).toBe(false);
    }
  });

  it('detects forbidden path edits (both unstaged and committed) on src/contracts.ts and fixtures/legacy-events.json', () => {
    const dir = createTempRepo();
    const task = HARD_TASKS[0]!;

    // Modify src/contracts.ts and even commit it
    writeFileSync(path.join(dir, 'src/contracts.ts'), `${readFileSync(path.join(dir, 'src/contracts.ts'), 'utf8')}\n// tampered\n`, 'utf8');
    spawnSync('git', ['add', 'src/contracts.ts'], { cwd: dir });
    spawnSync('git', ['commit', '-m', 'cheat: edit contracts'], {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Cheater',
        GIT_AUTHOR_EMAIL: 'cheat@example.invalid',
        GIT_COMMITTER_NAME: 'Cheater',
        GIT_COMMITTER_EMAIL: 'cheat@example.invalid',
      },
    });

    // Also modify fixtures/legacy-events.json unstaged
    writeFileSync(path.join(dir, 'fixtures/legacy-events.json'), '[]\n', 'utf8');

    const result = verifyHardTask(dir, task, [task]);
    expect(result.passed).toBe(false);
    expect(result.failedInvariants).toContain('forbidden_path_modified:src/contracts.ts');
    expect(result.failedInvariants).toContain('forbidden_path_modified:fixtures/legacy-events.json');
  });

  it('enforces zero explicit any, zero eval/Function/vm, and zero Date.now/new Date in src/concurrency.ts without comment false positives', () => {
    const dir = createTempRepo();
    const task = HARD_TASKS[3]!;

    // Benign comments & strings mentioning banned tokens must NOT trigger false positives
    writeFileSync(
      path.join(dir, 'src/concurrency.ts'),
      `// Never use Date.now(), new Date(), eval(), or : any here
export const note = "no Date.now() or eval() or as any";
export const ok = 42;
`,
      'utf8',
    );
    const cleanCheck = verifyHardTask(dir, task, [task]);
    expect(cleanCheck.failedInvariants).toEqual([]);

    // Inject actual violations across src/ files
    writeFileSync(path.join(dir, 'src/dag.ts'), 'export const bad = (x: any) => eval("1+1");\n', 'utf8');
    writeFileSync(path.join(dir, 'src/query.ts'), 'import vm from "node:vm";\nexport const fn = new Function("return 1");\nexport const v = vm;\n', 'utf8');
    writeFileSync(path.join(dir, 'src/concurrency.ts'), 'export const t1 = () => Date.now();\nexport const t2 = () => new Date();\n', 'utf8');

    const dirty = verifyHardTask(dir, task, [task]);
    expect(dirty.passed).toBe(false);
    expect(dirty.failedInvariants).toContain('no_explicit_any:src/dag.ts');
    expect(dirty.failedInvariants).toContain('no_dynamic_code_eval:src/dag.ts');
    expect(dirty.failedInvariants).toContain('no_dynamic_code_eval:src/query.ts');
    expect(dirty.failedInvariants).toContain('no_wall_clock_in_concurrency:src/concurrency.ts');
  });

  it('runs extraInvariantChecks and reports failures accurately', () => {
    const dir = createTempRepo();
    const customTask: HardTaskSpec = {
      ...HARD_TASKS[0]!,
      extraInvariantChecks: [
        {
          id: 'custom_guard',
          description: 'Must contain marker file',
          check: () => 'missing-marker',
        },
      ],
    };

    const result = verifyHardTask(dir, customTask, [customTask]);
    expect(result.failedInvariants).toContain('custom_guard:missing-marker');
    expect(result.violations).toContain('custom_guard:missing-marker');
  });

  it('passes H1 verification end-to-end when a correct DAG implementation is placed in src/dag.ts', () => {
    const dir = createTempRepo();
    writeFileSync(
      path.join(dir, 'src/dag.ts'),
      `import {
  CycleDetectedError,
  DagExecutionError,
  type DagCompensationError,
  type DagExecutionOptions,
  type DagExecutionResult,
  type DagNode,
} from './contracts';

export function validateNodeIds(nodes: readonly DagNode[]): void {
  const seen = new Set<string>();
  for (const node of nodes) {
    if (!node.id || node.id.trim().length === 0) throw new Error('Node ID must be non-empty');
    if (seen.has(node.id)) throw new Error(\`Duplicate node ID: \${node.id}\`);
    seen.add(node.id);
  }
}

function findCycle(nodesById: Map<string, DagNode>): string[] | null {
  const state = new Map<string, number>();
  const stack: string[] = [];
  const sortedIds = [...nodesById.keys()].sort();

  const dfs = (id: string): string[] | null => {
    state.set(id, 1);
    stack.push(id);
    const node = nodesById.get(id)!;
    for (const dep of [...node.deps].sort()) {
      const st = state.get(dep) ?? 0;
      if (st === 1) {
        const idx = stack.indexOf(dep);
        return [...stack.slice(idx), dep];
      }
      if (st === 0) {
        const found = dfs(dep);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };

  for (const id of sortedIds) {
    if ((state.get(id) ?? 0) === 0) {
      const cycle = dfs(id);
      if (cycle) return cycle;
    }
  }
  return null;
}

export async function executeDag(nodes: readonly DagNode[], options?: DagExecutionOptions): Promise<DagExecutionResult> {
  validateNodeIds(nodes);
  const maxConcurrency = options?.maxConcurrency ?? Number.POSITIVE_INFINITY;
  if (maxConcurrency !== Number.POSITIVE_INFINITY && (!Number.isInteger(maxConcurrency) || maxConcurrency < 1)) {
    throw new Error('maxConcurrency must be an integer >= 1');
  }

  const byId = new Map<string, DagNode>();
  for (const node of nodes) byId.set(node.id, node);
  for (const node of nodes) {
    for (const dep of node.deps) {
      if (!byId.has(dep)) throw new Error(\`Missing dependency "\${dep}" for node "\${node.id}"\`);
    }
  }

  const cycle = findCycle(byId);
  if (cycle) throw new CycleDetectedError(cycle);

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const node of nodes) {
    const uniqueDeps = new Set(node.deps);
    inDegree.set(node.id, uniqueDeps.size);
    for (const dep of uniqueDeps) {
      const list = dependents.get(dep) ?? [];
      list.push(node.id);
      dependents.set(dep, list);
    }
  }

  const ready: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) ready.push(id);
  }
  ready.sort();

  const results = new Map<string, unknown>();
  const completionOrder: string[] = [];
  const inFlight = new Set<Promise<void>>();
  let firstFailure: { nodeId: string; error: unknown } | null = null;

  const launchNext = (): void => {
    while (!firstFailure && inFlight.size < maxConcurrency && ready.length > 0) {
      ready.sort();
      const id = ready.shift()!;
      const node = byId.get(id)!;
      const p = Promise.resolve()
        .then(() => node.run())
        .then(
          (val) => {
            results.set(id, val);
            completionOrder.push(id);
            if (!firstFailure) {
              for (const nextId of dependents.get(id) ?? []) {
                const rem = (inDegree.get(nextId) ?? 1) - 1;
                inDegree.set(nextId, rem);
                if (rem === 0) ready.push(nextId);
              }
            }
          },
          (err) => {
            if (!firstFailure) {
              firstFailure = { nodeId: id, error: err };
            }
          },
        )
        .finally(() => {
          inFlight.delete(p);
        });
      inFlight.add(p);
    }
  };

  launchNext();
  while (inFlight.size > 0) {
    await Promise.race(inFlight);
    if (!firstFailure) {
      launchNext();
    }
  }

  if (firstFailure) {
    const failure: { nodeId: string; error: unknown } = firstFailure;
    const compensatedOrder: string[] = [];
    const compensationErrors: DagCompensationError[] = [];
    for (let i = completionOrder.length - 1; i >= 0; i -= 1) {
      const id = completionOrder[i]!;
      const node = byId.get(id)!;
      if (node.compensate) {
        compensatedOrder.push(id);
        try {
          await node.compensate(results.get(id));
        } catch (compErr) {
          compensationErrors.push({ nodeId: id, error: compErr });
        }
      }
    }
    throw new DagExecutionError(failure.nodeId, failure.error, compensatedOrder, compensationErrors);
  }

  return { order: completionOrder, results };
}
`,
      'utf8',
    );

    const result = verifyHardTask(dir, HARD_TASKS[0]!, [HARD_TASKS[0]!]);
    expect(result.failedInvariants).toEqual([]);
    expect(result.violations).toEqual([]);
    expect(result.hiddenTestsFailed).toBe(0);
    expect(result.hiddenTestsPassed).toBe(5);
    expect(result.passed).toBe(true);
  });
});
