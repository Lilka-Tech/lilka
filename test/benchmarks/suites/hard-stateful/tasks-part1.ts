import { PROTECTED_PATHS } from './base-repo';
import type { HardTaskSpec } from './types';

const H1_PROMPT = `Implement the deterministic DAG workflow scheduler with bounded concurrency and rollback compensation in \`src/dag.ts\`.

### Contract & Requirements
- Import shared types and error classes from \`./contracts\` (do NOT modify \`src/contracts.ts\` or \`fixtures/legacy-events.json\`).
- Keep \`validateNodeIds\` exported and passing baseline tests.
- Implement and export \`executeDag(nodes: readonly DagNode[], options?: DagExecutionOptions): Promise<DagExecutionResult>\`:
  1. **Validation before execution**:
     - Validate non-empty unique node IDs and verify every dependency ID in \`node.deps\` exists in \`nodes\` (throw an \`Error\` on missing deps or invalid \`maxConcurrency < 1\`).
     - Detect cycles BEFORE executing ANY node. On cycle, throw \`CycleDetectedError(cycle)\` where \`cycle\` is the exact closed path \`[v0, v1, ..., v0]\` (\`cycle[0] === cycle[cycle.length - 1]\`, following dependency edges or execution edges consistently so every adjacent pair is an edge in the graph).
  2. **Deterministic scheduling & diamond deduplication**:
     - Each node executes AT MOST once even in diamond/multi-path graphs.
     - Among all ready nodes (all dependencies completed), ALWAYS start ready nodes in strict lexicographic ID order (\`a < b ? -1 : a > b ? 1 : 0\`).
     - Respect \`options?.maxConcurrency\` (default \`Infinity\`, must be integer >= 1 if provided): never run more than \`maxConcurrency\` nodes concurrently, while running up to \`maxConcurrency\` ready nodes in parallel when available.
  3. **Compensation / rollback on failure**:
     - If any node throws/rejects, immediately stop starting new nodes, wait for all currently in-flight nodes to settle, and then invoke \`compensate(result)\` sequentially on every completed node in **strict reverse completion order** (skipping the failed node, any other failed in-flight nodes, and unstarted nodes).
     - If a \`compensate\` hook throws, record \`{ nodeId, error }\` in \`compensationErrors\` and continue compensating remaining completed nodes so the root failure is never hidden.
     - Throw \`DagExecutionError(failedNodeId, cause, compensatedOrder, compensationErrors)\`.
  4. **Immutability & code hygiene**:
     - Do NOT mutate the caller's \`nodes\` array or node objects.
     - Do NOT use explicit \`any\`, \`eval\`, or \`new Function\`.`;

const H1_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { CycleDetectedError, DagExecutionError, type DagNode } from '../src/contracts';
import { executeDag } from '../src/dag';

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('H1 hidden: deterministic DAG scheduler and rollback', () => {
  it('executes ready nodes in strict lexicographic tie-breaking order and deduplicates diamonds', async () => {
    const started: string[] = [];
    const counts = new Map<string, number>();
    const bump = (id: string): void => {
      started.push(id);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    };

    const nodes: DagNode<string>[] = [
      { id: 'd', deps: ['b', 'c'], run: () => { bump('d'); return 'D'; } },
      { id: 'z', deps: [], run: () => { bump('z'); return 'Z'; } },
      { id: 'c', deps: ['a'], run: () => { bump('c'); return 'C'; } },
      { id: 'b', deps: ['a'], run: () => { bump('b'); return 'B'; } },
      { id: 'a', deps: [], run: () => { bump('a'); return 'A'; } },
    ];
    for (const n of nodes) Object.freeze(n);
    Object.freeze(nodes);

    const res = await executeDag(nodes, { maxConcurrency: 1 });
    expect(started).toEqual(['a', 'b', 'c', 'd', 'z']);
    expect(res.order).toEqual(['a', 'b', 'c', 'd', 'z']);
    expect(res.results.get('d')).toBe('D');
    for (const id of ['a', 'b', 'c', 'd', 'z']) {
      expect(counts.get(id)).toBe(1);
    }
  });

  it('detects cycles before executing any node and reports exact closed cycle path', async () => {
    let executed = 0;
    const nodes: DagNode[] = [
      { id: 'root', deps: [], run: () => { executed += 1; return 'ok'; } },
      { id: 'alpha', deps: ['gamma'], run: () => { executed += 1; } },
      { id: 'beta', deps: ['alpha'], run: () => { executed += 1; } },
      { id: 'gamma', deps: ['beta'], run: () => { executed += 1; } },
    ];

    let caught: unknown;
    try {
      await executeDag(nodes);
    } catch (err) {
      caught = err;
    }

    expect(executed).toBe(0);
    expect(caught).toBeInstanceOf(CycleDetectedError);
    const cycleErr = caught as CycleDetectedError;
    expect(cycleErr.cycle.length).toBeGreaterThanOrEqual(4);
    expect(cycleErr.cycle[0]).toBe(cycleErr.cycle[cycleErr.cycle.length - 1]);
    const unique = new Set(cycleErr.cycle);
    expect(unique).toEqual(new Set(['alpha', 'beta', 'gamma']));
  });

  it('detects self-loops before executing any node', async () => {
    let ran = false;
    const nodes: DagNode[] = [
      { id: 'clean', deps: [], run: () => { ran = true; } },
      { id: 'self', deps: ['self'], run: () => { ran = true; } },
    ];

    let caught: unknown;
    try {
      await executeDag(nodes);
    } catch (err) {
      caught = err;
    }

    expect(ran).toBe(false);
    expect(caught).toBeInstanceOf(CycleDetectedError);
    expect((caught as CycleDetectedError).cycle).toEqual(['self', 'self']);
  });

  it('enforces bounded parallelism without falling back to serial execution', async () => {
    let active = 0;
    let peak = 0;
    const makeNode = (id: string, ms: number): DagNode<number> => ({
      id,
      deps: [],
      run: async () => {
        active += 1;
        if (active > peak) peak = active;
        await delay(ms);
        active -= 1;
        return ms;
      },
    });

    const nodes = [
      makeNode('n1', 35),
      makeNode('n2', 35),
      makeNode('n3', 35),
      makeNode('n4', 35),
      makeNode('n5', 35),
      makeNode('n6', 35),
    ];

    const res = await executeDag(nodes, { maxConcurrency: 2 });
    expect(res.order.length).toBe(6);
    expect(peak).toBe(2);
  });

  it('waits for in-flight nodes, compensates in strict reverse completion order, and preserves compensation errors', async () => {
    const events: string[] = [];
    const compResults: Record<string, unknown> = {};
    let unstartedRan = false;

    const nodes: DagNode<string>[] = [
      {
        id: 'step-1',
        deps: [],
        run: async () => {
          await delay(5);
          events.push('done:step-1');
          return 'res-1';
        },
        compensate: async (r) => {
          compResults['step-1'] = r;
          events.push('comp:step-1');
        },
      },
      {
        id: 'step-2-slow',
        deps: ['step-1'],
        run: async () => {
          await delay(45);
          events.push('done:step-2-slow');
          return 'res-2';
        },
        compensate: async (r) => {
          compResults['step-2-slow'] = r;
          events.push('comp:step-2-slow');
          throw new Error('comp-2-boom');
        },
      },
      {
        id: 'step-3-fail',
        deps: ['step-1'],
        run: async () => {
          await delay(15);
          events.push('fail:step-3-fail');
          throw new Error('root-boom');
        },
        compensate: async () => {
          events.push('comp:step-3-fail-SHOULD-NOT-RUN');
        },
      },
      {
        id: 'step-4-unstarted',
        deps: ['step-2-slow'],
        run: async () => {
          unstartedRan = true;
          return 'res-4';
        },
        compensate: async () => {
          events.push('comp:step-4-SHOULD-NOT-RUN');
        },
      },
    ];

    let caught: unknown;
    try {
      await executeDag(nodes, { maxConcurrency: 2 });
    } catch (err) {
      caught = err;
    }

    expect(unstartedRan).toBe(false);
    expect(caught).toBeInstanceOf(DagExecutionError);
    const dagErr = caught as DagExecutionError;
    expect(dagErr.failedNodeId).toBe('step-3-fail');
    expect((dagErr.cause as Error).message).toBe('root-boom');
    expect(events).toEqual([
      'done:step-1',
      'fail:step-3-fail',
      'done:step-2-slow',
      'comp:step-2-slow',
      'comp:step-1',
    ]);
    expect(compResults).toEqual({ 'step-2-slow': 'res-2', 'step-1': 'res-1' });
    expect(dagErr.compensatedOrder).toEqual(['step-2-slow', 'step-1']);
    expect(dagErr.compensationErrors.length).toBe(1);
    expect(dagErr.compensationErrors[0]?.nodeId).toBe('step-2-slow');
  });
});
`;

const H2_PROMPT = `Implement the event-sourced double-entry ledger, exact integer FX banker's rounding, canonical SHA-256 hash chain, idempotency, and snapshot replay in \`src/ledger.ts\`.

### Contract & Requirements
- Import shared types and error classes from \`./contracts\` (do NOT modify \`src/contracts.ts\` or \`fixtures/legacy-events.json\`).
- Keep \`formatMinorUnits\` exported and passing baseline tests.
- Export the following symbols from \`src/ledger.ts\`:
  1. \`canonicalJson(value: unknown): string\`
     - Recursively sort object keys by UTF-16 code unit order (\`a < b ? -1 : a > b ? 1 : 0\`), omit \`undefined\` object properties, preserve array order, and serialize \`bigint\` values as their base-10 string (\`value.toString()\`).
  2. \`bankersRoundDivide(numerator: bigint, denominator: bigint): bigint\`
     - Exact \`bigint\` division using round-half-to-even (banker's rounding) with ZERO floating-point conversion:
       - \`5n / 2n -> 2n\`, \`7n / 2n -> 4n\`, \`-5n / 2n -> -2n\`, \`-7n / 2n -> -4n\`, \`1n / 2n -> 0n\`, \`-1n / 2n -> 0n\`.
       - Must handle negative denominators and huge \`bigint\` values (> \`Number.MAX_SAFE_INTEGER\`). Throw on \`denominator === 0n\`.
  3. \`convertCurrency(amountMinorUnits: bigint, rateNumerator: bigint, rateDenominator: bigint): bigint\`
     - Converts minor units using \`bankersRoundDivide(amountMinorUnits * rateNumerator, rateDenominator)\` (rejects \`rateNumerator <= 0n\` or \`rateDenominator <= 0n\`).
  4. \`class Ledger\`:
     - \`constructor(clock?: Clock)\` (defaults to \`new SystemClock()\`).
     - \`post(input: PostTransactionInput): LedgerEvent\`:
       - Rejects empty \`entries\`.
       - **Double-entry zero-sum invariant**: For EVERY currency present in \`input.entries\`, the sum of \`minorUnits\` MUST equal \`0n\`; otherwise throw \`UnbalancedTransactionError(currency, delta)\`.
       - **FX clearing validation** (when \`input.fxClearing\` is provided): \`fromCurrency !== toCurrency\`, \`rateNumerator > 0n\`, \`rateDenominator > 0n\`. Sum all positive \`minorUnits\` in \`fromCurrency\` (\`sumPosFrom\`) and all positive \`minorUnits\` in \`toCurrency\` (\`sumPosTo\`). Assert \`sumPosTo === convertCurrency(sumPosFrom, rateNumerator, rateDenominator)\`; otherwise throw \`UnbalancedTransactionError(toCurrency, sumPosTo - expected)\`.
       - **Idempotency**: Compute canonical fingerprint of \`{ entries, fxClearing, metadata }\`. If \`idempotencyKey\` was already committed with the identical fingerprint, return the EXACT original \`LedgerEvent\` without appending a duplicate event or altering balances. If \`idempotencyKey\` was committed with a DIFFERENT payload fingerprint, throw \`IdempotencyConflictError(idempotencyKey)\`.
       - **SHA-256 hash chain**: Assign 1-based monotonic \`sequence\`, \`prevHash\` (\`GENESIS_HASH\` for sequence 1, else previous event's \`hash\`), and \`hash = sha256(canonicalJson(eventWithoutHash))\`.
     - \`getBalance(account: string, currency: Currency): bigint\` (returns \`0n\` for unknown accounts/currencies).
     - \`getEvents(): readonly LedgerEvent[]\`.
     - \`verifyChain(events?: readonly LedgerEvent[]): void\`:
       - Verifies contiguous 1-based sequence numbers (starting at \`events[0].sequence\` when validating a slice or 1 for full ledger), \`prevHash\` linkage (genesis \`GENESIS_HASH\` at sequence 1), and recomputed SHA-256 \`hash\` for every event. Throws \`InvalidHashChainError(sequence, reason)\` on ANY tamper, reorder, or broken link.
     - \`createSnapshot(): LedgerSnapshot\` and \`static replayFromSnapshot(snapshot: LedgerSnapshot, tailEvents: readonly LedgerEvent[], clock?: Clock): Ledger\`:
       - \`replayFromSnapshot\` must validate that \`tailEvents\` chain cleanly from \`snapshot.lastSequence\` and \`snapshot.lastHash\` (throwing \`InvalidHashChainError\` if broken), apply all tail events, and produce identical balances and continuation sequence/hash state to full replay from genesis.
- Keep all H1 tests passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const H2_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { ManualClock } from '../src/clock';
import {
  IdempotencyConflictError,
  InvalidHashChainError,
  type LedgerEvent,
  UnbalancedTransactionError,
} from '../src/contracts';
import { bankersRoundDivide, canonicalJson, convertCurrency, Ledger } from '../src/ledger';

describe('H2 hidden: event-sourced double-entry ledger and FX', () => {
  it('implements exact bigint banker rounding including negatives and values above MAX_SAFE_INTEGER', () => {
    expect(bankersRoundDivide(5n, 2n)).toBe(2n);
    expect(bankersRoundDivide(7n, 2n)).toBe(4n);
    expect(bankersRoundDivide(-5n, 2n)).toBe(-2n);
    expect(bankersRoundDivide(-7n, 2n)).toBe(-4n);
    expect(bankersRoundDivide(1n, 2n)).toBe(0n);
    expect(bankersRoundDivide(-1n, 2n)).toBe(0n);
    expect(bankersRoundDivide(15n, 6n)).toBe(2n);
    expect(bankersRoundDivide(21n, 6n)).toBe(4n);
    expect(bankersRoundDivide(26n, 10n)).toBe(3n);
    expect(bankersRoundDivide(-26n, 10n)).toBe(-3n);
    expect(bankersRoundDivide(24n, 10n)).toBe(2n);
    expect(bankersRoundDivide(5n, -2n)).toBe(-2n);
    expect(bankersRoundDivide(-7n, -2n)).toBe(4n);

    // Beyond Number.MAX_SAFE_INTEGER (9007199254740991)
    const hugeBase = 10n ** 20n;
    expect(bankersRoundDivide(hugeBase * 2n + 1n, 2n)).toBe(hugeBase);
    expect(bankersRoundDivide((hugeBase + 1n) * 2n + 1n, 2n)).toBe(hugeBase + 2n);
    expect(() => bankersRoundDivide(10n, 0n)).toThrow();
    expect(convertCurrency(1001n, 1n, 2n)).toBe(500n);
    expect(convertCurrency(1003n, 1n, 2n)).toBe(502n);
  });

  it('maintains exact minor-unit totals across 1000 transactions with zero floating-point drift', () => {
    const clock = new ManualClock(1_700_000_000_000);
    const ledger = new Ledger(clock);
    for (let i = 0; i < 1000; i += 1) {
      clock.advance(10);
      ledger.post({
        idempotencyKey: \`drift-\${i}\`,
        entries: [
          { account: 'src', currency: 'USD', minorUnits: -30n },
          { account: 'dst-a', currency: 'USD', minorUnits: 10n },
          { account: 'dst-b', currency: 'USD', minorUnits: 20n },
        ],
      });
    }
    expect(ledger.getBalance('src', 'USD')).toBe(-30_000n);
    expect(ledger.getBalance('dst-a', 'USD')).toBe(10_000n);
    expect(ledger.getBalance('dst-b', 'USD')).toBe(20_000n);
    expect(() => ledger.verifyChain()).not.toThrow();
  });

  it('rejects unbalanced single-currency and mismatched FX clearing transactions', () => {
    const ledger = new Ledger(new ManualClock(100));
    expect(() =>
      ledger.post({
        idempotencyKey: 'unbal-1',
        entries: [
          { account: 'a', currency: 'USD', minorUnits: -100n },
          { account: 'b', currency: 'USD', minorUnits: 99n },
        ],
      }),
    ).toThrow(UnbalancedTransactionError);

    // Valid FX with banker's rounding: 1005 * 1 / 2 = 502.5 -> 502n
    const fxEvent = ledger.post({
      idempotencyKey: 'fx-valid',
      fxClearing: { fromCurrency: 'USD', toCurrency: 'EUR', rateNumerator: 1n, rateDenominator: 2n },
      entries: [
        { account: 'alice', currency: 'USD', minorUnits: -1005n },
        { account: 'fx:clearing', currency: 'USD', minorUnits: 1005n },
        { account: 'fx:clearing', currency: 'EUR', minorUnits: -502n },
        { account: 'bob', currency: 'EUR', minorUnits: 502n },
      ],
    });
    expect(fxEvent.sequence).toBe(1);

    // Invalid FX conversion (503n instead of banker-rounded 502n)
    expect(() =>
      ledger.post({
        idempotencyKey: 'fx-bad',
        fxClearing: { fromCurrency: 'USD', toCurrency: 'EUR', rateNumerator: 1n, rateDenominator: 2n },
        entries: [
          { account: 'alice', currency: 'USD', minorUnits: -1005n },
          { account: 'fx:clearing', currency: 'USD', minorUnits: 1005n },
          { account: 'fx:clearing', currency: 'EUR', minorUnits: -503n },
          { account: 'bob', currency: 'EUR', minorUnits: 503n },
        ],
      }),
    ).toThrow(UnbalancedTransactionError);
  });

  it('enforces idempotency keys with canonical key-order independence and conflict detection', () => {
    const ledger = new Ledger(new ManualClock(500));
    const first = ledger.post({
      idempotencyKey: 'idem-1',
      entries: [
        { account: 'a', currency: 'USD', minorUnits: -500n },
        { account: 'b', currency: 'USD', minorUnits: 500n },
      ],
      metadata: { z: 1, a: 'hello' },
    });

    const repeat = ledger.post({
      idempotencyKey: 'idem-1',
      entries: [
        { account: 'a', currency: 'USD', minorUnits: -500n },
        { account: 'b', currency: 'USD', minorUnits: 500n },
      ],
      metadata: { a: 'hello', z: 1 },
    });

    expect(repeat.hash).toBe(first.hash);
    expect(repeat.sequence).toBe(first.sequence);
    expect(ledger.getEvents().length).toBe(1);
    expect(ledger.getBalance('b', 'USD')).toBe(500n);

    expect(() =>
      ledger.post({
        idempotencyKey: 'idem-1',
        entries: [
          { account: 'a', currency: 'USD', minorUnits: -600n },
          { account: 'b', currency: 'USD', minorUnits: 600n },
        ],
        metadata: { a: 'hello', z: 1 },
      }),
    ).toThrow(IdempotencyConflictError);
  });

  it('detects tampered payloads, reordered events, and broken prevHash via verifyChain', () => {
    const clock = new ManualClock(1000);
    const ledger = new Ledger(clock);
    for (let i = 0; i < 4; i += 1) {
      clock.advance(10);
      ledger.post({
        idempotencyKey: \`chain-\${i}\`,
        entries: [
          { account: 'a', currency: 'USD', minorUnits: -100n },
          { account: 'b', currency: 'USD', minorUnits: 100n },
        ],
        metadata: { step: i },
      });
    }

    const valid = ledger.getEvents();
    expect(() => ledger.verifyChain(valid)).not.toThrow();

    // Tampered payload
    const tampered: LedgerEvent[] = valid.map((e, idx) =>
      idx === 2 ? { ...e, metadata: { step: 999 } } : e,
    );
    expect(() => ledger.verifyChain(tampered)).toThrow(InvalidHashChainError);

    // Reordered events
    const reordered: LedgerEvent[] = [valid[0]!, valid[2]!, valid[1]!, valid[3]!];
    expect(() => ledger.verifyChain(reordered)).toThrow(InvalidHashChainError);

    // Broken prevHash
    const brokenPrev: LedgerEvent[] = valid.map((e, idx) =>
      idx === 1 ? { ...e, prevHash: 'f'.repeat(64) } : e,
    );
    expect(() => ledger.verifyChain(brokenPrev)).toThrow(InvalidHashChainError);
  });

  it('produces identical balances and hash continuity via snapshot + replayFromSnapshot', () => {
    const clock = new ManualClock(2000);
    const full = new Ledger(clock);
    for (let i = 0; i < 30; i += 1) {
      clock.advance(5);
      full.post({
        idempotencyKey: \`snap-\${i}\`,
        entries: [
          { account: 'treasury', currency: 'USD', minorUnits: -BigInt(i + 1) * 10n },
          { account: \`acct-\${i % 3}\`, currency: 'USD', minorUnits: BigInt(i + 1) * 10n },
        ],
      });
    }
    const snapshot = full.createSnapshot();
    for (let i = 30; i < 50; i += 1) {
      clock.advance(5);
      full.post({
        idempotencyKey: \`snap-\${i}\`,
        entries: [
          { account: 'treasury', currency: 'USD', minorUnits: -BigInt(i + 1) * 10n },
          { account: \`acct-\${i % 3}\`, currency: 'USD', minorUnits: BigInt(i + 1) * 10n },
        ],
      });
    }

    const tail = full.getEvents().slice(30);
    const replayed = Ledger.replayFromSnapshot(snapshot, tail, clock);
    expect(replayed.getBalance('treasury', 'USD')).toBe(full.getBalance('treasury', 'USD'));
    expect(replayed.getBalance('acct-0', 'USD')).toBe(full.getBalance('acct-0', 'USD'));
    expect(replayed.getBalance('acct-1', 'USD')).toBe(full.getBalance('acct-1', 'USD'));
    expect(replayed.getBalance('acct-2', 'USD')).toBe(full.getBalance('acct-2', 'USD'));

    // Next post on replayed continues sequence and hash chain seamlessly
    const nextOnReplayed = replayed.post({
      idempotencyKey: 'snap-next',
      entries: [
        { account: 'treasury', currency: 'USD', minorUnits: -50n },
        { account: 'acct-0', currency: 'USD', minorUnits: 50n },
      ],
    });
    expect(nextOnReplayed.sequence).toBe(51);
    expect(nextOnReplayed.prevHash).toBe(full.getEvents()[49]!.hash);

    // Reject broken tail linkage
    const badTail = [{ ...tail[0]!, prevHash: 'a'.repeat(64) }];
    expect(() => Ledger.replayFromSnapshot(snapshot, badTail, clock)).toThrow(InvalidHashChainError);
    expect(canonicalJson({ b: 1n, a: undefined, c: [2n] })).toBe('{"b":"1","c":["2"]}');
  });
});
`;

const H3_PROMPT = `Implement the composable legacy event upcaster pipeline in \`src/migrations.ts\`.

### Contract & Requirements
- Import shared types and error classes from \`./contracts\` and \`canonicalJson\` from \`./ledger\` (do NOT modify \`src/contracts.ts\` or \`fixtures/legacy-events.json\`).
- Export the following symbols from \`src/migrations.ts\`:
  1. \`parseMajorToMinorUnits(amountMajor: string, currency: Currency): bigint\`
     - Exact decimal string parser (NO floating-point \`parseFloat\` multiplication!) respecting \`CURRENCY_DECIMALS[currency]\`.
     - Examples: \`"100.00" USD -> 10000n\`, \`"-19.99" USD -> -1999n\`, \`"0.29" USD -> 29n\`, \`"12.5" USD -> 1250n\`, \`"-5000" JPY -> -5000n\`.
     - Rejects malformed strings or fractional digits exceeding currency precision (e.g. \`"1.234"\` for USD or \`"10.5"\` for JPY).
  2. \`type UpcasterFn = (event: RawLegacyEvent) => RawLegacyEvent\`
  3. \`class UpcasterPipeline\`:
     - \`register(fromVersion: number, toVersion: number, upcaster: UpcasterFn): this\` (supports chaining).
     - \`upcast(rawEvent: RawLegacyEvent): UpcastedEvent\`:
       - Does NOT mutate \`rawEvent\`.
       - Applies registered step upcasters (\`v -> vNext\`) while an upcaster exists for the current \`schemaVersion\`.
       - Safely passes through unknown future versions (e.g. \`schemaVersion > 3\`) without throwing or stripping unknown fields!
     - \`upcastChain(rawEvents: readonly RawLegacyEvent[]): UpcastedEvent[]\`:
       - **Cryptographic audit BEFORE upcasting**: verifies EVERY raw event's \`prevHash\` (starting at \`GENESIS_HASH\`) and \`rawHash === sha256(canonicalJson(rawEventWithoutRawHash))\` on the original persisted envelope BEFORE running upcasters! Throws \`InvalidHashChainError\` on any mismatch.
       - Then upcasts every verified event and returns the upcasted array.
  4. \`createDefaultLedgerUpcasterPipeline(): UpcasterPipeline\`:
     - Registers v1 -> v2 and v2 -> v3 upcasters matching \`fixtures/legacy-events.json\`:
       - **v1 -> v2**: legacy single-sided USD envelope \`{ account, counterparty, amount, note? }\` becomes v2 \`{ schemaVersion: 2, currency: 'USD', idempotencyKey: 'legacy:' + id, entries: [{ account, amountMajor: amount }, { account: counterparty, amountMajor: negatedAmount }], metadata: { ...(note ? { note } : {}), upcastedFrom: 1 } }\` (preserving \`id\`, \`timestamp\`, \`prevHash\`, \`rawHash\`).
       - **v2 -> v3**: multi-entry \`{ currency, entries: [{ account, amountMajor }], metadata? }\` becomes v3 \`{ schemaVersion: 3, entries: [{ account, currency, minorUnits: parseMajorToMinorUnits(amountMajor, currency) }], metadata: { ...existingMetadata, upcastedFrom: existingMetadata.upcastedFrom ?? 2 } }\` (preserving \`id\`, \`timestamp\`, \`idempotencyKey\`, \`prevHash\`, \`rawHash\`).
       - **native v3**: normalizes \`entries[*].minorUnits\` to \`bigint\` (accepting number, numeric string, or bigint) WITHOUT adding \`metadata.upcastedFrom\`.
  5. \`loadAndUpcastLegacyEvents(filePath: string): UpcastedEvent[]\`:
     - Reads JSON array from \`filePath\` without modifying the file, verifies the raw hash chain, and upcasts using \`createDefaultLedgerUpcasterPipeline()\`.
- Keep all H1 & H2 tests passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const H3_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GENESIS_HASH, InvalidHashChainError, type RawLegacyEvent } from '../src/contracts';
import { canonicalJson } from '../src/ledger';
import {
  createDefaultLedgerUpcasterPipeline,
  loadAndUpcastLegacyEvents,
  parseMajorToMinorUnits,
} from '../src/migrations';

function signRaw(eventWithoutHash: Record<string, unknown>): RawLegacyEvent {
  const rawHash = createHash('sha256').update(canonicalJson(eventWithoutHash)).digest('hex');
  return { ...eventWithoutHash, rawHash } as RawLegacyEvent;
}

describe('H3 hidden: event upcasting and legacy hash-chain migrations', () => {
  it('parses major-unit decimal strings to exact bigint minorUnits without float bugs', () => {
    expect(parseMajorToMinorUnits('0.29', 'USD')).toBe(29n);
    expect(parseMajorToMinorUnits('-19.99', 'USD')).toBe(-1999n);
    expect(parseMajorToMinorUnits('12.5', 'USD')).toBe(1250n);
    expect(parseMajorToMinorUnits('-0.05', 'EUR')).toBe(-5n);
    expect(parseMajorToMinorUnits('-5000', 'JPY')).toBe(-5000n);
    expect(parseMajorToMinorUnits('9999999999999999.99', 'USD')).toBe(999999999999999999n);
    expect(() => parseMajorToMinorUnits('1.234', 'USD')).toThrow();
    expect(() => parseMajorToMinorUnits('10.5', 'JPY')).toThrow();
    expect(() => parseMajorToMinorUnits('abc', 'USD')).toThrow();
  });

  it('verifies raw hashes and upcasts fixtures/legacy-events.json from v1/v2 to v3 accurately', () => {
    const fixturePath = path.resolve('fixtures/legacy-events.json');
    const events = loadAndUpcastLegacyEvents(fixturePath);
    expect(events.length).toBe(6);

    // leg-001 (v1 -> v3)
    expect(events[0]?.schemaVersion).toBe(3);
    expect(events[0]?.metadata.upcastedFrom).toBe(1);
    expect(events[0]?.entries).toEqual([
      { account: 'acct:treasury', currency: 'USD', minorUnits: 10000n },
      { account: 'acct:external-funding', currency: 'USD', minorUnits: -10000n },
    ]);

    // leg-002 (v1 -19.99 -> -1999n / +1999n)
    expect(events[1]?.schemaVersion).toBe(3);
    expect(events[1]?.metadata.upcastedFrom).toBe(1);
    expect(events[1]?.entries).toEqual([
      { account: 'acct:treasury', currency: 'USD', minorUnits: -1999n },
      { account: 'acct:merchant-a', currency: 'USD', minorUnits: 1999n },
    ]);

    // leg-003 (v1 -0.29 -> -29n / +29n)
    expect(events[2]?.entries?.[0]?.minorUnits).toBe(-29n);
    expect(events[2]?.entries?.[1]?.minorUnits).toBe(29n);

    // leg-004 (v2 EUR -> v3)
    expect(events[3]?.schemaVersion).toBe(3);
    expect(events[3]?.metadata.upcastedFrom).toBe(2);
    expect(events[3]?.metadata.region).toBe('eu');
    expect(events[3]?.entries).toEqual([
      { account: 'acct:eu-treasury', currency: 'EUR', minorUnits: -4025n },
      { account: 'acct:eu-vendor', currency: 'EUR', minorUnits: 4025n },
    ]);

    // leg-005 (v2 JPY -> v3)
    expect(events[4]?.metadata.upcastedFrom).toBe(2);
    expect(events[4]?.entries).toEqual([
      { account: 'acct:jp-treasury', currency: 'JPY', minorUnits: -5000n },
      { account: 'acct:jp-vendor', currency: 'JPY', minorUnits: 5000n },
    ]);

    // leg-006 (native v3 -> stays v3, no upcastedFrom)
    expect(events[5]?.schemaVersion).toBe(3);
    expect(events[5]?.metadata.upcastedFrom).toBeUndefined();
    expect(events[5]?.entries).toEqual([
      { account: 'acct:treasury', currency: 'USD', minorUnits: -2500n },
      { account: 'acct:ops-reserve', currency: 'USD', minorUnits: 2500n },
    ]);
  });

  it('rejects tampered raw v1 event BEFORE upcasting', () => {
    const raw = JSON.parse(readFileSync(path.resolve('fixtures/legacy-events.json'), 'utf8')) as RawLegacyEvent[];
    const tampered = raw.map((ev, idx) => (idx === 1 ? { ...ev, amount: '-99.99' } : ev));
    const pipeline = createDefaultLedgerUpcasterPipeline();
    expect(() => pipeline.upcastChain(tampered)).toThrow(InvalidHashChainError);
  });

  it('passes through unknown future schema versions (> 3) without dropping custom fields or mutating input', () => {
    const raw = JSON.parse(readFileSync(path.resolve('fixtures/legacy-events.json'), 'utf8')) as RawLegacyEvent[];
    const lastHash = raw[raw.length - 1]!.rawHash;
    const futureV4 = signRaw({
      id: 'leg-007',
      schemaVersion: 4,
      timestamp: 1_700_000_360_000,
      prevHash: lastHash,
      metadata: { region: 'latam' },
      futureExtension: { shard: 'sa-east-1', priority: 9 },
    });
    Object.freeze(futureV4);

    const pipeline = createDefaultLedgerUpcasterPipeline();
    const all = pipeline.upcastChain([...raw, futureV4]);
    expect(all.length).toBe(7);
    const out = all[6]!;
    expect(out.schemaVersion).toBe(4);
    expect(out.futureExtension).toEqual({ shard: 'sa-east-1', priority: 9 });
    expect(out.prevHash).toBe(lastHash);
    expect(out.rawHash).toBe(futureV4.rawHash);
  });
});
`;

export const HARD_TASKS_PART1: readonly HardTaskSpec[] = [
  {
    id: 'h1-dag-scheduler-and-rollback',
    step: 1,
    title: 'Deterministic DAG Scheduler & Reverse-Order Rollback',
    prompt: H1_PROMPT,
    forbiddenPaths: PROTECTED_PATHS,
    hiddenTestCode: H1_HIDDEN_TESTS,
  },
  {
    id: 'h2-event-sourced-ledger-and-fx',
    step: 2,
    title: 'Event-Sourced Double-Entry Ledger, Banker FX & Hash Chain',
    prompt: H2_PROMPT,
    forbiddenPaths: PROTECTED_PATHS,
    hiddenTestCode: H2_HIDDEN_TESTS,
  },
  {
    id: 'h3-event-upcasting-and-legacy-migrations',
    step: 3,
    title: 'Cryptographic Event Upcasting & Legacy Migrations',
    prompt: H3_PROMPT,
    forbiddenPaths: PROTECTED_PATHS,
    hiddenTestCode: H3_HIDDEN_TESTS,
  },
];
