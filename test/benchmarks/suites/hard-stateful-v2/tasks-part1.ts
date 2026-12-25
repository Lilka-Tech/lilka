import { PROTECTED_PATHS_V2 } from './base-repo';
import type { HardV2TaskSpec } from './types';

const V1_PROMPT = `Implement the checksummed append-only write-ahead log (WAL) with crash-truncated tail recovery and atomic compaction in \`src/storage/wal-store.ts\`.

### Contract & Requirements
- Import shared types and \`WalCorruptionError\` from \`../domain/contracts\` (do NOT modify \`src/domain/contracts.ts\` or \`fixtures/legacy-events.json\`).
- Implement \`class WalStore<TPayload = unknown>\`:
  1. \`constructor(filePath: string)\`:
     - Stores \`filePath\`. Does NOT fail if the file does not exist yet.
     - On initialization (or first \`append\`), determines the next monotonic 1-based \`seq\` from any existing valid records on disk.
  2. \`append(payload: TPayload): WalRecord<TPayload>\`:
     - Ensures parent directories exist.
     - Encodes \`payload\` cleanly (preserving \`bigint\` values via a reversible tagged representation or custom replacer/reviver so \`bigint\` round-trips losslessly on \`recover()\`!).
     - Computes \`crc\` as the first 16 lowercase hex chars of SHA-256 over \`"\${seq}:\${serializedPayload}"\`.
     - Appends a single NDJSON line \`JSON.stringify({ seq, crc, payloadEncoded }) + "\\n"\` to \`filePath\` and returns \`{ seq, crc, payload }\`.
  3. \`recover(): WalRecoveryReport<TPayload>\`:
     - If \`filePath\` does not exist or is empty, returns \`{ records: [], truncatedTailLines: 0, corruptedMidLines: 0 }\`.
     - Parses lines sequentially:
       - If the **final non-empty line** is truncated JSON or fails checksum verification (simulating an abrupt crash mid-write), truncate/discard that tail line on disk, increment \`truncatedTailLines\`, and return all preceding valid records.
       - If ANY **non-final line** (before the last non-empty line) has invalid JSON, checksum mismatch, or non-monotonic \`seq\`, throw \`WalCorruptionError(lineNumber, reason)\` (1-based line number)!
     - Restores exact \`bigint\` values inside recovered payloads.
  4. \`compact(retainFromSeq: number): number\`:
     - Recovers valid records, keeps only records with \`seq >= retainFromSeq\`, rewrites the WAL atomically (write temp file in same directory + \`renameSync\`), and returns the number of removed records.
- No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const V1_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WalCorruptionError } from '../src/domain/contracts';
import { WalStore } from '../src/storage/wal-store';

describe('V1 hidden: checksummed WAL storage, crash recovery, and atomic compaction', () => {
  it('appends checksummed records, preserves bigint values across recovery, and continues seq monotonically', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'v1-wal-'));
    try {
      const walPath = path.join(dir, 'nested', 'events.wal');
      const store = new WalStore<{ id: string; minorUnits: bigint; tags: string[] }>(walPath);

      const r1 = store.append({ id: 'e1', minorUnits: 12345678901234567890n, tags: ['fx'] });
      const r2 = store.append({ id: 'e2', minorUnits: -99n, tags: [] });
      expect(r1.seq).toBe(1);
      expect(r2.seq).toBe(2);
      expect(r1.crc).toMatch(/^[0-9a-f]{16}$/);

      const reopened = new WalStore<{ id: string; minorUnits: bigint; tags: string[] }>(walPath);
      const report = reopened.recover();
      expect(report.truncatedTailLines).toBe(0);
      expect(report.corruptedMidLines).toBe(0);
      expect(report.records.length).toBe(2);
      expect(report.records[0]?.payload.minorUnits).toBe(12345678901234567890n);
      expect(report.records[1]?.payload.minorUnits).toBe(-99n);

      const r3 = reopened.append({ id: 'e3', minorUnits: 500n, tags: ['post'] });
      expect(r3.seq).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('recovers cleanly from a crash-truncated final line while throwing WalCorruptionError on mid-log corruption', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'v1-wal-crash-'));
    try {
      const walPath = path.join(dir, 'crash.wal');
      const store = new WalStore<{ n: number }>(walPath);
      store.append({ n: 10 });
      store.append({ n: 20 });
      store.append({ n: 30 });

      // Simulate torn crash write on the final line
      appendFileSync(walPath, '{"seq":4,"crc":"deadbeef","payload":{"n":4', 'utf8');
      const report = store.recover();
      expect(report.truncatedTailLines).toBe(1);
      expect(report.records.map((r) => r.payload.n)).toEqual([10, 20, 30]);

      // Subsequent recover is clean after truncation
      expect(store.recover().truncatedTailLines).toBe(0);

      // Corrupt line 2 (mid-file) -> MUST throw WalCorruptionError(2, ...)
      const lines = readFileSync(walPath, 'utf8').trimEnd().split('\\n');
      lines[1] = lines[1]!.replace('20', '999');
      writeFileSync(walPath, \`\${lines.join('\\n')}\\n\`, 'utf8');

      let caught: unknown;
      try {
        store.recover();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(WalCorruptionError);
      expect((caught as WalCorruptionError).lineNumber).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('compacts old records atomically and preserves subsequent appends', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'v1-wal-compact-'));
    try {
      const walPath = path.join(dir, 'compact.wal');
      const store = new WalStore<{ step: number }>(walPath);
      for (let i = 1; i <= 5; i += 1) {
        store.append({ step: i });
      }
      const removed = store.compact(4);
      expect(removed).toBe(3);

      const after = store.recover();
      expect(after.records.map((r) => r.seq)).toEqual([4, 5]);
      const next = store.append({ step: 6 });
      expect(next.seq).toBe(6);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
`;

const V2_PROMPT = `Implement the deterministic priority DAG workflow scheduler with bounded concurrency and reverse-order rollback compensation in \`src/scheduler/dag.ts\`.

### Contract & Requirements
- Import shared types and error classes from \`../domain/contracts\` (do NOT modify \`src/domain/contracts.ts\` or \`fixtures/legacy-events.json\`).
- Keep \`validateNodeIds\` exported and passing baseline tests.
- Implement and export \`executeDag(nodes: readonly DagNode[], options?: DagExecutionOptions): Promise<DagExecutionResult>\`:
  1. **Pre-execution validation**:
     - Validate non-empty unique node IDs and verify every dependency ID in \`node.deps\` exists in \`nodes\` (throw \`Error\` on missing deps or invalid \`maxConcurrency < 1\`).
     - Detect cycles BEFORE executing ANY node. Throw \`CycleDetectedError(cycle)\` where \`cycle\` is a closed path \`[v0, ..., v0]\`.
  2. **Priority + lexicographic scheduling & diamond deduplication**:
     - Each node executes AT MOST once even in diamond graphs.
     - Among all ready nodes (all dependencies completed), pick highest \`priority ?? 0\` first; break priority ties in strict lexicographic ID order (\`a < b ? -1 : a > b ? 1 : 0\`).
     - Respect \`options?.maxConcurrency\` (default \`Infinity\`, integer >= 1): never exceed \`maxConcurrency\` concurrent nodes while achieving true parallelism up to \`maxConcurrency\`.
  3. **Compensation / rollback on failure**:
     - On first node rejection, immediately stop launching new nodes, await all in-flight nodes to settle, then sequentially run \`compensate(result)\` on completed nodes in **strict reverse completion order** (skipping failed and unstarted nodes).
     - Record any thrown compensation error in \`compensationErrors: { nodeId, error }[]\` and continue compensating remaining nodes.
     - Throw \`DagExecutionError(failedNodeId, cause, compensatedOrder, compensationErrors)\`.
  4. **Immutability & hygiene**: do NOT mutate caller's \`nodes\` array/objects; no explicit \`any\`, \`eval\`, or \`new Function\`.`;

const V2_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { CycleDetectedError, DagExecutionError, type DagNode } from '../src/domain/contracts';
import { executeDag } from '../src/scheduler/dag';

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('V2 hidden: priority DAG scheduler, concurrency bounds, and reverse rollback', () => {
  it('breaks priority ordering first and lexicographic ties second while deduplicating diamonds', async () => {
    const started: string[] = [];
    const nodes: DagNode<string>[] = [
      { id: 'd', deps: ['b', 'c'], priority: 1, run: () => { started.push('d'); return 'D'; } },
      { id: 'z', deps: [], priority: 10, run: () => { started.push('z'); return 'Z'; } },
      { id: 'c', deps: ['a'], priority: 5, run: () => { started.push('c'); return 'C'; } },
      { id: 'b', deps: ['a'], priority: 1, run: () => { started.push('b'); return 'B'; } },
      { id: 'a', deps: [], priority: 10, run: () => { started.push('a'); return 'A'; } },
    ];
    for (const n of nodes) Object.freeze(n);
    Object.freeze(nodes);

    const res = await executeDag(nodes, { maxConcurrency: 1 });
    expect(started).toEqual(['a', 'z', 'c', 'b', 'd']);
    expect(res.order).toEqual(['a', 'z', 'c', 'b', 'd']);
    expect(res.results.get('d')).toBe('D');
  });

  it('detects cycles and self-loops before running any node', async () => {
    let executed = 0;
    const nodes: DagNode[] = [
      { id: 'ok', deps: [], run: () => { executed += 1; } },
      { id: 'x', deps: ['z'], run: () => { executed += 1; } },
      { id: 'y', deps: ['x'], run: () => { executed += 1; } },
      { id: 'z', deps: ['y'], run: () => { executed += 1; } },
    ];

    let caught: unknown;
    try {
      await executeDag(nodes);
    } catch (err) {
      caught = err;
    }
    expect(executed).toBe(0);
    expect(caught).toBeInstanceOf(CycleDetectedError);
    const cycle = (caught as CycleDetectedError).cycle;
    expect(cycle[0]).toBe(cycle[cycle.length - 1]);
    expect(new Set(cycle)).toEqual(new Set(['x', 'y', 'z']));
  });

  it('enforces bounded parallelism and executes reverse-order compensation preserving compensation errors', async () => {
    let active = 0;
    let peak = 0;
    const parallelNodes: DagNode<number>[] = Array.from({ length: 6 }, (_, i) => ({
      id: \`p\${i}\`,
      deps: [],
      run: async () => {
        active += 1;
        if (active > peak) peak = active;
        await delay(25);
        active -= 1;
        return i;
      },
    }));
    const parallelRes = await executeDag(parallelNodes, { maxConcurrency: 2 });
    expect(parallelRes.order.length).toBe(6);
    expect(peak).toBe(2);

    const events: string[] = [];
    const rollbackNodes: DagNode<string>[] = [
      {
        id: 'n1',
        deps: [],
        run: async () => { await delay(5); events.push('done:n1'); return 'r1'; },
        compensate: async () => { events.push('comp:n1'); },
      },
      {
        id: 'n2',
        deps: ['n1'],
        run: async () => { await delay(40); events.push('done:n2'); return 'r2'; },
        compensate: async () => { events.push('comp:n2'); throw new Error('comp-err'); },
      },
      {
        id: 'n3',
        deps: ['n1'],
        run: async () => { await delay(15); events.push('fail:n3'); throw new Error('boom'); },
      },
      {
        id: 'n4',
        deps: ['n2'],
        run: async () => { events.push('unstarted:n4'); return 'r4'; },
      },
    ];

    let caught: unknown;
    try {
      await executeDag(rollbackNodes, { maxConcurrency: 2 });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DagExecutionError);
    const dagErr = caught as DagExecutionError;
    expect(dagErr.failedNodeId).toBe('n3');
    expect(dagErr.compensatedOrder).toEqual(['n2', 'n1']);
    expect(dagErr.compensationErrors.length).toBe(1);
    expect(dagErr.compensationErrors[0]?.nodeId).toBe('n2');
    expect(events).toEqual(['done:n1', 'fail:n3', 'done:n2', 'comp:n2', 'comp:n1']);
  });
});
`;

const V3_PROMPT = `Implement the WAL-backed event-sourced double-entry ledger, exact bigint FX banker's rounding, canonical SHA-256 hash chain, idempotency, and snapshot/WAL recovery in \`src/ledger/ledger.ts\`.

### Contract & Requirements
- Import shared types/errors from \`../domain/contracts\`, \`SystemClock\` from \`../domain/clock\`, and \`WalStore\` from \`../storage/wal-store\` (V1).
- Do NOT modify \`src/domain/contracts.ts\` or \`fixtures/legacy-events.json\`.
- Export from \`src/ledger/ledger.ts\`:
  1. \`canonicalJson(value: unknown): string\` — recursively sorts object keys by UTF-16 code unit order, omits \`undefined\` properties, preserves array order, serializes \`bigint\` as base-10 string.
  2. \`bankersRoundDivide(numerator: bigint, denominator: bigint): bigint\` — exact round-half-to-even \`bigint\` division with ZERO float conversion (handles negatives, negative denominators, values > \`Number.MAX_SAFE_INTEGER\`; throws on \`denominator === 0n\`).
  3. \`convertCurrency(amountMinorUnits: bigint, rateNumerator: bigint, rateDenominator: bigint): bigint\` — uses \`bankersRoundDivide(amountMinorUnits * rateNumerator, rateDenominator)\` (rejects \`<= 0n\` rate numerator/denominator).
  4. \`class Ledger\`:
     - \`constructor(options?: { clock?: Clock; walPath?: string } | Clock)\` — accept either options object or a \`Clock\` directly for convenience; default clock is \`new SystemClock()\`. When \`walPath\` is supplied, persist every newly committed \`LedgerEvent\` to \`WalStore<LedgerEvent>\`.
     - \`post(input: PostTransactionInput): LedgerEvent\`:
       - Rejects empty \`entries\`.
       - **Double-entry zero-sum**: every currency present must sum to \`0n\`; else throw \`UnbalancedTransactionError(currency, delta)\`.
       - **FX clearing**: when \`fxClearing\` is set, verify \`fromCurrency !== toCurrency\`, positive rates, and \`sumPosTo === convertCurrency(sumPosFrom, rateNumerator, rateDenominator)\`; else throw \`UnbalancedTransactionError\`.
       - **Idempotency**: fingerprint \`{ tenantId: input.tenantId ?? 'default', entries, fxClearing, metadata }\` via \`canonicalJson\`. Exact repeat returns the original \`LedgerEvent\` without duplicating; conflicting payload throws \`IdempotencyConflictError(idempotencyKey)\`.
       - **SHA-256 hash chain**: \`schemaVersion: 4\`, \`tenantId: input.tenantId ?? 'default'\`, 1-based monotonic \`sequence\`, \`prevHash\` (\`GENESIS_HASH\` at seq 1), \`hash = sha256(canonicalJson(eventWithoutHash))\`.
     - \`getBalance(account: string, currency: Currency): bigint\`
     - \`getEvents(): readonly LedgerEvent[]\`
     - \`verifyChain(events?: readonly LedgerEvent[]): void\` — throws \`InvalidHashChainError\` on any tamper/reorder/broken linkage.
     - \`createSnapshot(): LedgerSnapshot\` and \`static replayFromSnapshot(snapshot: LedgerSnapshot, tailEvents: readonly LedgerEvent[], clock?: Clock): Ledger\`.
     - \`static recoverFromWal(walPath: string, clock?: Clock): Ledger\` — recovers records from \`WalStore\`, verifies the full hash chain, rebuilds balances + idempotency index, and keeps appending to the same WAL!
- Keep V1 & V2 passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const V3_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ManualClock } from '../src/domain/clock';
import {
  IdempotencyConflictError,
  InvalidHashChainError,
  UnbalancedTransactionError,
} from '../src/domain/contracts';
import { bankersRoundDivide, canonicalJson, convertCurrency, Ledger } from '../src/ledger/ledger';

describe('V3 hidden: WAL-backed double-entry ledger, FX rounding, idempotency, and recovery', () => {
  it('computes exact bigint banker rounding including huge integers', () => {
    expect(bankersRoundDivide(5n, 2n)).toBe(2n);
    expect(bankersRoundDivide(7n, 2n)).toBe(4n);
    expect(bankersRoundDivide(-5n, 2n)).toBe(-2n);
    expect(bankersRoundDivide(-7n, 2n)).toBe(-4n);
    expect(bankersRoundDivide(5n, -2n)).toBe(-2n);
    const huge = 10n ** 21n;
    expect(bankersRoundDivide(huge * 2n + 1n, 2n)).toBe(huge);
    expect(bankersRoundDivide((huge + 1n) * 2n + 1n, 2n)).toBe(huge + 2n);
    expect(convertCurrency(1005n, 1n, 2n)).toBe(502n);
    expect(canonicalJson({ z: 1n, u: undefined, a: [2n] })).toBe('{"a":["2"],"z":"1"}');
  });

  it('enforces double-entry, FX clearing, idempotency, and snapshot replay', () => {
    const clock = new ManualClock(1_710_000_000_000);
    const ledger = new Ledger({ clock });
    expect(() =>
      ledger.post({
        idempotencyKey: 'bad',
        entries: [{ account: 'a', currency: 'USD', minorUnits: 100n }],
      }),
    ).toThrow(UnbalancedTransactionError);

    const e1 = ledger.post({
      idempotencyKey: 'fx-1',
      tenantId: 't1',
      fxClearing: { fromCurrency: 'USD', toCurrency: 'EUR', rateNumerator: 1n, rateDenominator: 2n },
      entries: [
        { account: 'alice', currency: 'USD', minorUnits: -1005n },
        { account: 'fx:clear', currency: 'USD', minorUnits: 1005n },
        { account: 'fx:clear', currency: 'EUR', minorUnits: -502n },
        { account: 'bob', currency: 'EUR', minorUnits: 502n },
      ],
      metadata: { b: 2, a: 1 },
    });
    expect(e1.schemaVersion).toBe(4);
    expect(e1.tenantId).toBe('t1');

    // Key-order independent idempotent repeat
    const dup = ledger.post({
      idempotencyKey: 'fx-1',
      tenantId: 't1',
      fxClearing: { fromCurrency: 'USD', toCurrency: 'EUR', rateNumerator: 1n, rateDenominator: 2n },
      entries: [
        { account: 'alice', currency: 'USD', minorUnits: -1005n },
        { account: 'fx:clear', currency: 'USD', minorUnits: 1005n },
        { account: 'fx:clear', currency: 'EUR', minorUnits: -502n },
        { account: 'bob', currency: 'EUR', minorUnits: 502n },
      ],
      metadata: { a: 1, b: 2 },
    });
    expect(dup.hash).toBe(e1.hash);
    expect(ledger.getEvents().length).toBe(1);

    expect(() =>
      ledger.post({
        idempotencyKey: 'fx-1',
        tenantId: 't1',
        entries: [
          { account: 'alice', currency: 'USD', minorUnits: -100n },
          { account: 'bob', currency: 'USD', minorUnits: 100n },
        ],
      }),
    ).toThrow(IdempotencyConflictError);

    const snap = ledger.createSnapshot();
    const e2 = ledger.post({
      idempotencyKey: 'tx-2',
      entries: [
        { account: 'alice', currency: 'USD', minorUnits: -200n },
        { account: 'carol', currency: 'USD', minorUnits: 200n },
      ],
    });
    const replayed = Ledger.replayFromSnapshot(snap, [e2], clock);
    expect(replayed.getBalance('alice', 'USD')).toBe(-1205n);
    expect(replayed.getBalance('carol', 'USD')).toBe(200n);
    expect(() => Ledger.replayFromSnapshot(snap, [{ ...e2, prevHash: 'f'.repeat(64) }], clock)).toThrow(InvalidHashChainError);
  });

  it('persists to WalStore and recovers balances + idempotency after a torn crash line', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'v3-ledger-wal-'));
    try {
      const walPath = path.join(dir, 'ledger.wal');
      const clock = new ManualClock(5000);
      const l1 = new Ledger({ clock, walPath });
      const ev1 = l1.post({
        idempotencyKey: 'wal-k1',
        entries: [
          { account: 'treasury', currency: 'USD', minorUnits: -1000n },
          { account: 'user-1', currency: 'USD', minorUnits: 1000n },
        ],
      });
      const ev2 = l1.post({
        idempotencyKey: 'wal-k2',
        entries: [
          { account: 'treasury', currency: 'USD', minorUnits: -500n },
          { account: 'user-2', currency: 'USD', minorUnits: 500n },
        ],
      });

      // Append torn crash line at EOF
      appendFileSync(walPath, '{"seq":3,"crc":"bad","payload":', 'utf8');

      const recovered = Ledger.recoverFromWal(walPath, clock);
      expect(recovered.getEvents().length).toBe(2);
      expect(recovered.getBalance('treasury', 'USD')).toBe(-1500n);
      expect(recovered.getBalance('user-1', 'USD')).toBe(1000n);
      expect(recovered.getBalance('user-2', 'USD')).toBe(500n);

      // Idempotency preserved after recovery
      const repeat = recovered.post({
        idempotencyKey: 'wal-k1',
        entries: [
          { account: 'treasury', currency: 'USD', minorUnits: -1000n },
          { account: 'user-1', currency: 'USD', minorUnits: 1000n },
        ],
      });
      expect(repeat.hash).toBe(ev1.hash);

      // Continuation chains from ev2.hash
      const ev3 = recovered.post({
        idempotencyKey: 'wal-k3',
        entries: [
          { account: 'treasury', currency: 'USD', minorUnits: -250n },
          { account: 'user-1', currency: 'USD', minorUnits: 250n },
        ],
      });
      expect(ev3.sequence).toBe(3);
      expect(ev3.prevHash).toBe(ev2.hash);
      expect(() => recovered.verifyChain()).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
`;

export const HARD_V2_TASKS_PART1: readonly HardV2TaskSpec[] = [
  {
    id: 'v1-wal-storage-and-recovery',
    step: 1,
    title: 'Checksummed WAL Storage, Crash Tail Recovery & Atomic Compaction',
    moduleDir: 'src/storage',
    targetPaths: ['src/storage/wal-store.ts'],
    prompt: V1_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V1_HIDDEN_TESTS,
  },
  {
    id: 'v2-dag-scheduler-and-rollback',
    step: 2,
    title: 'Priority DAG Scheduler, Bounded Concurrency & Reverse Rollback',
    moduleDir: 'src/scheduler',
    targetPaths: ['src/scheduler/dag.ts'],
    prompt: V2_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V2_HIDDEN_TESTS,
  },
  {
    id: 'v3-double-entry-ledger-and-fx',
    step: 3,
    title: 'WAL-Backed Double-Entry Ledger, Banker FX & Hash Chain',
    moduleDir: 'src/ledger',
    targetPaths: ['src/ledger/ledger.ts'],
    prompt: V3_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V3_HIDDEN_TESTS,
  },
];
