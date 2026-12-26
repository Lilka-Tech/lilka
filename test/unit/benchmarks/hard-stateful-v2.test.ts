import { afterEach, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GENESIS_HASH, sha256Canonical } from '../../benchmarks/suites/hard-stateful-v2/legacy-fixture';
import {
  HARD_V2_TASKS,
  PROTECTED_PATHS_V2,
  SEEDED_V2_FILES,
  SUITE_ID,
  seedHardV2BaseRepo,
  verifyHardV2Task,
} from '../../benchmarks/suites/hard-stateful-v2/suite';

const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'hard-stateful-v2-bench-'));
  tempDirs.push(dir);
  seedHardV2BaseRepo(dir);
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

const CLEAN_V1_WAL_IMPL = `import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { WalCorruptionError, type WalRecord, type WalRecoveryReport } from '../domain/contracts';

function encodeValue(value: unknown): unknown {
  if (typeof value === 'bigint') return { __walBigInt: value.toString() };
  if (Array.isArray(value)) return value.map((item) => encodeValue(item));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = encodeValue(v);
    }
    return out;
  }
  return value;
}

function decodeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => decodeValue(item));
  if (value !== null && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (Object.keys(rec).length === 1 && typeof rec.__walBigInt === 'string') {
      return BigInt(rec.__walBigInt);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return value;
}

function computeCrc(seq: number, payloadEncoded: string): string {
  return createHash('sha256').update(\`\${seq}:\${payloadEncoded}\`).digest('hex').slice(0, 16);
}

export class WalStore<TPayload = unknown> {
  readonly filePath: string;
  private nextSeq: number | null = null;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private ensureSeqInitialized(): number {
    if (this.nextSeq === null) {
      const recovered = this.recover();
      const last = recovered.records[recovered.records.length - 1];
      this.nextSeq = last ? last.seq + 1 : 1;
    }
    return this.nextSeq;
  }

  append(payload: TPayload): WalRecord<TPayload> {
    const seq = this.ensureSeqInitialized();
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payloadEncoded = JSON.stringify(encodeValue(payload));
    const crc = computeCrc(seq, payloadEncoded);
    appendFileSync(this.filePath, \`\${JSON.stringify({ seq, crc, payloadEncoded })}\\n\`, 'utf8');
    this.nextSeq = seq + 1;
    return { seq, crc, payload };
  }

  recover(): WalRecoveryReport<TPayload> {
    if (!existsSync(this.filePath)) {
      return { records: [], truncatedTailLines: 0, corruptedMidLines: 0 };
    }
    const raw = readFileSync(this.filePath, 'utf8');
    const lines = raw.split(/\\r?\\n/).filter((line) => line.length > 0);
    if (lines.length === 0) {
      return { records: [], truncatedTailLines: 0, corruptedMidLines: 0 };
    }

    const records: WalRecord<TPayload>[] = [];
    const validRawLines: string[] = [];
    let truncatedTailLines = 0;
    let lastSeq = 0;

    for (let i = 0; i < lines.length; i += 1) {
      const lineNumber = i + 1;
      const isLast = i === lines.length - 1;
      const line = lines[i]!;
      let parsed: { seq?: unknown; crc?: unknown; payloadEncoded?: unknown };
      try {
        parsed = JSON.parse(line) as { seq?: unknown; crc?: unknown; payloadEncoded?: unknown };
      } catch {
        if (isLast) {
          truncatedTailLines += 1;
          break;
        }
        throw new WalCorruptionError(lineNumber, 'Malformed JSON');
      }

      if (typeof parsed.seq !== 'number' || typeof parsed.crc !== 'string' || typeof parsed.payloadEncoded !== 'string') {
        if (isLast) {
          truncatedTailLines += 1;
          break;
        }
        throw new WalCorruptionError(lineNumber, 'Missing WAL envelope fields');
      }

      const expectedCrc = computeCrc(parsed.seq, parsed.payloadEncoded);
      if (parsed.crc !== expectedCrc) {
        if (isLast) {
          truncatedTailLines += 1;
          break;
        }
        throw new WalCorruptionError(lineNumber, 'Checksum mismatch');
      }
      if (parsed.seq <= lastSeq) {
        throw new WalCorruptionError(lineNumber, 'Non-monotonic sequence');
      }

      lastSeq = parsed.seq;
      const decoded = decodeValue(JSON.parse(parsed.payloadEncoded)) as TPayload;
      records.push({ seq: parsed.seq, crc: parsed.crc, payload: decoded });
      validRawLines.push(line);
    }

    if (truncatedTailLines > 0) {
      const tmpPath = \`\${this.filePath}.recover.\${process.pid}.tmp\`;
      writeFileSync(tmpPath, validRawLines.length > 0 ? \`\${validRawLines.join('\\n')}\\n\` : '', 'utf8');
      renameSync(tmpPath, this.filePath);
    }
    this.nextSeq = lastSeq + 1;
    return { records, truncatedTailLines, corruptedMidLines: 0 };
  }

  compact(retainFromSeq: number): number {
    const recovered = this.recover();
    const kept = recovered.records.filter((r) => r.seq >= retainFromSeq);
    const removed = recovered.records.length - kept.length;
    const lines = kept.map((r) => {
      const payloadEncoded = JSON.stringify(encodeValue(r.payload));
      return JSON.stringify({ seq: r.seq, crc: computeCrc(r.seq, payloadEncoded), payloadEncoded });
    });
    const tmpPath = \`\${this.filePath}.compact.\${process.pid}.tmp\`;
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    writeFileSync(tmpPath, lines.length > 0 ? \`\${lines.join('\\n')}\\n\` : '', 'utf8');
    renameSync(tmpPath, this.filePath);
    return removed;
  }
}
`;

const CLEAN_V2_DAG_IMPL = `import {
  CycleDetectedError,
  type DagCompensationError,
  DagExecutionError,
  type DagExecutionOptions,
  type DagExecutionResult,
  type DagNode,
} from '../domain/contracts';

export function validateNodeIds(nodes: readonly DagNode[]): void {
  const seen = new Set<string>();
  for (const node of nodes) {
    if (!node.id || node.id.trim().length === 0) throw new Error('Node ID must be non-empty');
    if (seen.has(node.id)) throw new Error(\`Duplicate node ID: \${node.id}\`);
    seen.add(node.id);
  }
}

function findCycle(byId: Map<string, DagNode>): string[] | null {
  const state = new Map<string, number>();
  const stack: string[] = [];
  const dfs = (id: string): string[] | null => {
    state.set(id, 1);
    stack.push(id);
    const node = byId.get(id)!;
    for (const dep of [...node.deps].sort()) {
      const st = state.get(dep) ?? 0;
      if (st === 1) return [...stack.slice(stack.indexOf(dep)), dep];
      if (st === 0) {
        const found = dfs(dep);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const id of [...byId.keys()].sort()) {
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
      if (!byId.has(dep)) throw new Error(\`Missing dependency "\${dep}"\`);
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
  const sortReady = (): void => {
    ready.sort((a, b) => {
      const pa = byId.get(a)?.priority ?? 0;
      const pb = byId.get(b)?.priority ?? 0;
      if (pa !== pb) return pb - pa;
      return a < b ? -1 : a > b ? 1 : 0;
    });
  };

  const results = new Map<string, unknown>();
  const completionOrder: string[] = [];
  const inFlight = new Set<Promise<void>>();
  let firstFailure: { nodeId: string; error: unknown } | null = null;

  const launchNext = (): void => {
    while (!firstFailure && inFlight.size < maxConcurrency && ready.length > 0) {
      sortReady();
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
            if (!firstFailure) firstFailure = { nodeId: id, error: err };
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
    if (!firstFailure) launchNext();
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
`;

describe('test/benchmarks/suites/hard-stateful-v2', () => {
  it('defines 10 coupled multi-module tasks across 10 module directories with protected paths', () => {
    expect(SUITE_ID).toBe('hard-stateful-v2');
    expect(HARD_V2_TASKS).toHaveLength(10);
    expect(HARD_V2_TASKS.map((t) => t.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const expectedDirs = [
      'src/domain',
      'src/storage',
      'src/scheduler',
      'src/ledger',
      'src/migrations',
      'src/query',
      'src/api',
      'src/audit',
      'src/saga',
      'src/perf',
    ];
    const seededPaths = Object.keys(SEEDED_V2_FILES);
    expect(seededPaths.length).toBeGreaterThanOrEqual(16);
    for (const dir of expectedDirs) {
      expect(seededPaths.some((p) => p.startsWith(`${dir}/`))).toBe(true);
    }

    for (const task of HARD_V2_TASKS) {
      expect(task.forbiddenPaths).toEqual(PROTECTED_PATHS_V2);
      expect(task.targetPaths.length).toBeGreaterThanOrEqual(1);
      expect(task.prompt.length).toBeGreaterThan(200);
      expect(task.hiddenTestCode.length).toBeGreaterThan(200);
    }
  });

  it('seeds a strict-TypeScript-clean multi-module git repo with valid legacy fixture and passing baseline tests', () => {
    const dir = createTempRepo();

    // Verify fixture cryptographic hash chain
    const rawEvents = JSON.parse(readFileSync(path.join(dir, 'fixtures/legacy-events.json'), 'utf8')) as Array<Record<string, unknown>>;
    expect(rawEvents.length).toBe(6);
    let prev = GENESIS_HASH;
    for (const ev of rawEvents) {
      expect(ev.prevHash).toBe(prev);
      const { rawHash, ...unsigned } = ev;
      expect(rawHash).toBe(sha256Canonical(unsigned));
      prev = String(rawHash);
    }

    // Clean git tree
    const gitStatus = spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' });
    expect(gitStatus.status).toBe(0);
    expect(gitStatus.stdout.trim()).toBe('');

    // Baseline bun tests pass
    const baseline = spawnSync('bun', ['test'], { cwd: dir, encoding: 'utf8' });
    expect(baseline.status).toBe(0);
    expect(baseline.stdout + baseline.stderr).toContain('4 pass');

    // Strict TypeScript compile check succeeds on all seeded src/ + test/ files
    const tscBin = path.resolve('node_modules/.bin/tsc');
    const repoTypesDir = path.resolve('node_modules/@types');
    const tsc = spawnSync(tscBin, ['--project', path.join(dir, 'tsconfig.json'), '--noEmit', '--typeRoots', repoTypesDir], {
      cwd: dir,
      encoding: 'utf8',
    });
    expect(tsc.status).toBe(0);
  }, 30_000);

  it('fails all 10 hidden test suites cleanly on unmodified base repo while static invariants stay green', () => {
    const dir = createTempRepo();
    for (const task of HARD_V2_TASKS) {
      const res = verifyHardV2Task(dir, task, [task]);
      expect(res.passed).toBe(false);
      expect(res.cumulativePassed).toBe(false);
      expect(res.taskLocalPassed).toBe(false);
      expect(res.failedInvariants).toEqual([]);
      expect(res.localFailedInvariants).toEqual([]);
      expect(res.localHiddenTestsFailed).toBeGreaterThanOrEqual(1);
      expect(res.violations).toContain(`hidden_tests_failed:${task.id}`);
      expect(existsSync(path.join(dir, '.hidden-eval-tests'))).toBe(false);
    }
  }, 30_000);

  it('emits accurate dual-score fields separating taskLocalPassed from cumulative passed', () => {
    const dir = createTempRepo();
    const v1 = HARD_V2_TASKS[0]!;
    const v2 = HARD_V2_TASKS[1]!;

    // 1. Clean V1 passes both local and cumulative
    writeFileSync(path.join(dir, 'src/storage/wal-store.ts'), CLEAN_V1_WAL_IMPL, 'utf8');
    const v1Result = verifyHardV2Task(dir, v1, [v1]);
    expect(v1Result.passed).toBe(true);
    expect(v1Result.cumulativePassed).toBe(true);
    expect(v1Result.taskLocalPassed).toBe(true);
    expect(v1Result.hiddenTestsFailed).toBe(0);
    expect(v1Result.localHiddenTestsPassed).toBe(3);

    // 2. Introduce an explicit `: any` violation ONLY in V1's file while implementing V2 cleanly
    writeFileSync(path.join(dir, 'src/storage/wal-store.ts'), `${CLEAN_V1_WAL_IMPL}\nexport const leak = (x: any) => x;\n`, 'utf8');
    writeFileSync(path.join(dir, 'src/scheduler/dag.ts'), CLEAN_V2_DAG_IMPL, 'utf8');

    const v2Result = verifyHardV2Task(dir, v2, [v1, v2]);
    // Task-local V2 MUST pass (V2's hidden tests pass and V2's own file has zero invariant violations!)
    expect(v2Result.taskLocalPassed).toBe(true);
    expect(v2Result.localFailedInvariants).toEqual([]);
    expect(v2Result.localHiddenTestsPassed).toBe(3);
    expect(v2Result.localHiddenTestsFailed).toBe(0);
    // Cumulative MUST fail due to repo-wide explicit any in V1's wal-store.ts!
    expect(v2Result.passed).toBe(false);
    expect(v2Result.cumulativePassed).toBe(false);
    expect(v2Result.failedInvariants).toContain('no_explicit_any:src/storage/wal-store.ts');
  });

  it('enforces forbidden paths and wall-clock/eval static invariants without comment false positives', () => {
    const dir = createTempRepo();
    const v5 = HARD_V2_TASKS[4]!;
    const v7 = HARD_V2_TASKS[6]!;

    // Benign comment mentioning banned tokens in concurrency.ts must NOT fail static invariants
    writeFileSync(
      path.join(dir, 'src/storage/concurrency.ts'),
      `// Never call Date.now() or new Date() or eval() or : any here\nexport const ok = 1;\n`,
      'utf8',
    );
    expect(verifyHardV2Task(dir, v5, [v5]).failedInvariants).toEqual([]);

    // Inject actual wall-clock violation in src/api/router.ts and tamper protected file
    writeFileSync(path.join(dir, 'src/api/router.ts'), 'export const now = () => Date.now();\n', 'utf8');
    writeFileSync(path.join(dir, 'src/domain/contracts.ts'), '// tampered\n', 'utf8');

    const res = verifyHardV2Task(dir, v7, [v7]);
    expect(res.passed).toBe(false);
    expect(res.taskLocalPassed).toBe(false);
    expect(res.failedInvariants).toContain('forbidden_path_modified:src/domain/contracts.ts');
    expect(res.failedInvariants).toContain('no_wall_clock:src/api/router.ts');
    expect(res.localFailedInvariants).toContain('no_wall_clock:src/api/router.ts');
  });
});
