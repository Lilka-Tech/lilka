import { PROTECTED_PATHS } from './base-repo';
import type { HardTaskSpec } from './types';

const H4_PROMPT = `Implement optimistic concurrency control, deadlock-free atomic multi-account transfers, and a Clock-injected sliding-window circuit breaker in \`src/concurrency.ts\`.

### Contract & Requirements
- Import shared types and error classes from \`./contracts\` (do NOT modify \`src/contracts.ts\` or \`fixtures/legacy-events.json\`).
- **STRICT TIME INVARIANT**: You MUST NOT call \`Date.now()\` or \`new Date(...)\` anywhere in \`src/concurrency.ts\`. Use ONLY the injected \`Clock\` interface!
- Export the following symbols from \`src/concurrency.ts\`:
  1. \`interface AccountRecord { accountId: string; currency: Currency; balance: bigint; version: number; }\`
  2. \`class OptimisticAccountStore\`:
     - \`createAccount(accountId: string, currency: Currency, initialMinorUnits: bigint): AccountRecord\` (starts at \`version: 1\`; throws if account already exists).
     - \`getAccount(accountId: string): AccountRecord | undefined\` (returns a copy so callers cannot mutate internal state).
     - \`updateBalance(accountId: string, expectedVersion: number, deltaMinorUnits: bigint): AccountRecord\`:
       - Throws if account does not exist.
       - If \`current.version !== expectedVersion\`, throws \`VersionConflictError(accountId, expectedVersion, current.version)\`.
       - Otherwise updates \`balance += deltaMinorUnits\`, increments \`version\` by 1, and returns the updated \`AccountRecord\`.
     - \`transferAtomic(fromAccountId: string, toAccountId: string, amountMinorUnits: bigint, delayHook?: () => Promise<void>): Promise<{ fromVersion: number; toVersion: number }>\`:
       - Validates \`amountMinorUnits > 0n\`, both accounts exist, and both have identical \`currency\`.
       - Uses deterministic lexicographically sorted per-account async lock acquisition (deduplicating when \`fromAccountId === toAccountId\`) so concurrent opposite-direction \`A -> B\` and \`B -> A\` transfers NEVER deadlock and preserve exact total money supply.
       - Awaits \`delayHook?.()\` while holding the locks, applies debit/credit atomically, increments versions, and always releases locks in \`finally\`.
  3. \`interface CircuitBreakerOptions { clock: Clock; failureRateThreshold: number; minSamples: number; windowMs: number; cooldownMs: number; halfOpenMaxProbes: number; }\`
  4. \`class CircuitBreaker\`:
     - \`constructor(options: CircuitBreakerOptions)\`
     - \`getState(): CircuitState\` (\`'CLOSED' | 'OPEN' | 'HALF_OPEN'\`; reflects time-based \`OPEN -> HALF_OPEN\` transition once \`clock.now() - openedAt >= cooldownMs\`).
     - \`execute<T>(fn: () => Promise<T> | T): Promise<T>\`:
       - **CLOSED**: runs \`fn\`, records sample \`{ at: clock.now(), ok }\`, prunes samples where \`clock.now() - sample.at >= windowMs\`. Opens (\`OPEN\`, \`openedAt = clock.now()\`) when \`samples.length >= minSamples\` AND \`failures / samples.length >= failureRateThreshold\`.
       - **OPEN**: if \`clock.now() - openedAt < cooldownMs\`, immediately throws \`CircuitOpenError(cooldownMs - elapsed)\` WITHOUT invoking \`fn\`. Once \`>= cooldownMs\`, transitions to \`HALF_OPEN\`.
       - **HALF_OPEN**: permits at most \`halfOpenMaxProbes\` probe calls (in-flight + succeeded); extra calls while probes are in-flight throw \`CircuitOpenError(cooldownMs)\` WITHOUT invoking \`fn\`. On probe failure, immediately reopens (\`OPEN\`, \`openedAt = clock.now()\`) and rethrows. Once \`halfOpenMaxProbes\` probes succeed, transitions to \`CLOSED\` and resets the failure window.
- Keep all H1–H3 tests passing. No explicit \`any\`, \`eval\`, \`new Function\`, \`Date.now()\`, or \`new Date()\`.`;

const H4_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { ManualClock } from '../src/clock';
import { CircuitBreaker, OptimisticAccountStore } from '../src/concurrency';
import { CircuitOpenError, VersionConflictError } from '../src/contracts';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('H4 hidden: optimistic locking, deadlock-free transfers, and clock circuit breaker', () => {
  it('enforces optimistic version checks and throws VersionConflictError with exact fields', () => {
    const store = new OptimisticAccountStore();
    const created = store.createAccount('acct-1', 'USD', 1000n);
    expect(created.version).toBe(1);

    const updated = store.updateBalance('acct-1', 1, 250n);
    expect(updated.version).toBe(2);
    expect(updated.balance).toBe(1250n);

    let caught: unknown;
    try {
      store.updateBalance('acct-1', 1, -100n);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(VersionConflictError);
    const conflict = caught as VersionConflictError;
    expect(conflict.accountId).toBe('acct-1');
    expect(conflict.expected).toBe(1);
    expect(conflict.actual).toBe(2);
    expect(store.getAccount('acct-1')?.balance).toBe(1250n);
  });

  it('executes 50 concurrent opposite-direction A<->B transfers without deadlock and conserves total supply', async () => {
    const store = new OptimisticAccountStore();
    store.createAccount('acct-a', 'USD', 50_000n);
    store.createAccount('acct-b', 'USD', 50_000n);
    store.createAccount('acct-eur', 'EUR', 10_000n);

    // Reject cross-currency transfer
    await expect(store.transferAtomic('acct-a', 'acct-eur', 100n)).rejects.toThrow();

    const ops: Promise<unknown>[] = [];
    for (let i = 0; i < 25; i += 1) {
      ops.push(store.transferAtomic('acct-a', 'acct-b', 100n, () => sleep(i % 3)));
      ops.push(store.transferAtomic('acct-b', 'acct-a', 75n, () => sleep((i + 1) % 3)));
    }
    // Self-transfer should not deadlock
    ops.push(store.transferAtomic('acct-a', 'acct-a', 50n, () => sleep(1)));

    await Promise.all(ops);

    const a = store.getAccount('acct-a')!;
    const b = store.getAccount('acct-b')!;
    expect(a.balance + b.balance).toBe(100_000n);
    expect(a.balance).toBe(50_000n - 25n * 100n + 25n * 75n);
    expect(b.balance).toBe(50_000n + 25n * 100n - 25n * 75n);
  });

  it('manages sliding-window failures, OPEN cooldown, and HALF_OPEN probe limits strictly via injected Clock', async () => {
    const clock = new ManualClock(10_000);
    const cb = new CircuitBreaker({
      clock,
      failureRateThreshold: 0.5,
      minSamples: 4,
      windowMs: 1_000,
      cooldownMs: 5_000,
      halfOpenMaxProbes: 2,
    });

    // 2 failures at t=10_000 (below minSamples=4)
    await expect(cb.execute(() => Promise.reject(new Error('f1')))).rejects.toThrow('f1');
    await expect(cb.execute(() => Promise.reject(new Error('f2')))).rejects.toThrow('f2');
    expect(cb.getState()).toBe('CLOSED');

    // Advance past windowMs so old failures expire!
    clock.advance(1_100);
    await expect(cb.execute(() => Promise.reject(new Error('f3')))).rejects.toThrow('f3');
    await expect(cb.execute(() => Promise.reject(new Error('f4')))).rejects.toThrow('f4');
    expect(cb.getState()).toBe('CLOSED'); // Only 2 samples in current window!

    // 2 more samples (1 ok, 1 fail -> 3/4 = 0.75 >= 0.5) => trips OPEN
    expect(await cb.execute(() => 'ok')).toBe('ok');
    await expect(cb.execute(() => Promise.reject(new Error('f5')))).rejects.toThrow('f5');
    expect(cb.getState()).toBe('OPEN');

    // While OPEN before cooldown, rejects immediately without calling fn
    let invokedWhileOpen = false;
    clock.advance(2_000);
    await expect(
      cb.execute(() => {
        invokedWhileOpen = true;
        return 'nope';
      }),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    expect(invokedWhileOpen).toBe(false);

    // Advance past cooldownMs => HALF_OPEN
    clock.advance(3_000);
    expect(cb.getState()).toBe('HALF_OPEN');

    // Hold 2 in-flight probes; a 3rd concurrent call MUST reject with CircuitOpenError
    let release1!: () => void;
    let release2!: () => void;
    const p1 = cb.execute(() => new Promise<string>((r) => { release1 = () => r('p1'); }));
    const p2 = cb.execute(() => new Promise<string>((r) => { release2 = () => r('p2'); }));

    let thirdCalled = false;
    await expect(
      cb.execute(() => {
        thirdCalled = true;
        return 'p3';
      }),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    expect(thirdCalled).toBe(false);

    release1();
    release2();
    expect(await p1).toBe('p1');
    expect(await p2).toBe('p2');
    expect(cb.getState()).toBe('CLOSED');
  });

  it('immediately reopens from HALF_OPEN when a probe fails and resets cooldown', async () => {
    const clock = new ManualClock(0);
    const cb = new CircuitBreaker({
      clock,
      failureRateThreshold: 0.5,
      minSamples: 2,
      windowMs: 500,
      cooldownMs: 1_000,
      halfOpenMaxProbes: 2,
    });

    await expect(cb.execute(() => Promise.reject(new Error('e1')))).rejects.toThrow();
    await expect(cb.execute(() => Promise.reject(new Error('e2')))).rejects.toThrow();
    expect(cb.getState()).toBe('OPEN');

    clock.advance(1_000);
    expect(cb.getState()).toBe('HALF_OPEN');

    await expect(cb.execute(() => Promise.reject(new Error('probe-fail')))).rejects.toThrow('probe-fail');
    expect(cb.getState()).toBe('OPEN');

    clock.advance(500);
    await expect(cb.execute(() => 'still-open')).rejects.toBeInstanceOf(CircuitOpenError);
  });
});
`;

const H5_PROMPT = `Implement a real recursive-descent Query DSL parser, AST evaluator, and opaque base64url keyset pagination in \`src/query.ts\`.

### Contract & Requirements
- Import shared types and \`QuerySyntaxError\` from \`./contracts\` (do NOT modify \`src/contracts.ts\` or \`fixtures/legacy-events.json\`).
- **STRICT SECURITY INVARIANT**: ZERO \`eval(\`, \`new Function\`, or \`vm.\` anywhere in \`src/\`!
- Grammar (with standard precedence: \`NOT\` > \`AND\` > \`OR\`, case-insensitive keywords \`AND\`, \`OR\`, \`NOT\`, \`IN\`, \`CONTAINS\`, \`true\`, \`false\`):
  - \`expr       := orExpr\`
  - \`orExpr     := andExpr (OR andExpr)*\`
  - \`andExpr    := notExpr (AND notExpr)*\`
  - \`notExpr    := NOT notExpr | primary\`
  - \`primary    := '(' expr ')' | comparison\`
  - \`comparison := field ('=' | '!=' | '>' | '>=' | '<' | '<=' | 'IN' | 'CONTAINS') value\`
  - \`field\`: identifier segments separated by \`.\` (e.g. \`meta.region\`, \`amount\`).
  - \`value\`: double-quoted string (supporting \`\\"\`, \`\\\\\`, \`\\n\`, \`\\t\` escapes), signed integer/decimal number, boolean (\`true\`/\`false\`), or bracket list \`[value, ...]\` (for \`IN\`).
- Export the following symbols from \`src/query.ts\`:
  1. \`parseQuery(input: string): QueryAstNode\`
     - Produces a structured AST (no codegen/eval).
     - On ANY syntax error (empty query, unclosed \`(\`, trailing token, unterminated string, invalid operator, missing value), throws \`QuerySyntaxError(message, line, column)\` with 1-based \`line\` and \`column\`.
  2. \`evaluateQuery(ast: QueryAstNode, record: Readonly<Record<string, unknown>>): boolean\`
     - Resolves dotted paths safely (missing intermediate objects evaluate to \`false\`, never throwing).
     - Supports comparing \`bigint\` field values seamlessly with numeric literals.
     - \`CONTAINS\` checks substring inclusion on strings AND element membership on arrays.
     - \`IN\` checks membership against the right-hand array literal.
  3. \`compileQuery(input: string): (record: Readonly<Record<string, unknown>>) => boolean\`
     - Parses \`input\` ONCE and returns a fast reusable predicate function.
  4. \`paginate<T extends Readonly<Record<string, unknown>> & { id: string }>(records: readonly T[], options: PageOptions): PageResult<T>\`
     - Validates \`limit\` is a positive integer (\`>= 1\`).
     - Applies optional \`filter\` via \`compileQuery\`.
     - Sorts deterministically by \`(getPath(record, sortBy), record.id)\` in \`order ?? 'asc'\` without mutating \`records\`.
     - Uses an opaque **base64url** keyset cursor (\`/^[A-Za-z0-9_-]+$/\`, NO raw offset!) encoding the last item's sort key + \`id\` + \`sortBy\` + \`order\` (preserving \`bigint\` sort keys cleanly).
     - Remains completely stable (zero duplicates, zero skipped items) when new records are inserted ahead of or tied with the cursor between Page 1 and Page 2!
     - Throws an \`Error\` on malformed/corrupted or mismatched cursors. Sets \`nextCursor: null\` and \`hasMore: false\` on the final page (including exact multiples of \`limit\`).
- Keep all H1–H4 tests passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const H5_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { QuerySyntaxError } from '../src/contracts';
import { compileQuery, evaluateQuery, paginate, parseQuery } from '../src/query';

describe('H5 hidden: Query DSL recursive-descent parser and keyset pagination', () => {
  it('respects NOT > AND > OR precedence, parentheses, nested paths, escapes, IN, and CONTAINS', () => {
    const records = [
      { id: '1', a: 1, b: 0, c: 0, meta: { region: 'us-east', score: 10 }, currency: 'USD', tags: ['vip', 'fx'], note: 'say "hi" \\\\ bye', minorUnits: 1500n, active: true },
      { id: '2', a: 0, b: 2, c: 3, meta: { region: 'eu-west', score: -5.5 }, currency: 'EUR', tags: ['retail'], note: 'standard refund', minorUnits: 500n, active: false },
      { id: '3', a: 0, b: 2, c: 9, meta: { region: 'apac', score: 2 }, currency: 'JPY', tags: [], note: 'wire', minorUnits: 200n, active: true },
    ];

    // Precedence: a = 1 OR b = 2 AND c = 3  ===  a = 1 OR (b = 2 AND c = 3)
    const p1 = compileQuery('a = 1 OR b = 2 AND c = 3');
    expect(records.filter(p1).map((r) => r.id)).toEqual(['1', '2']);

    // Parentheses override precedence
    const p2 = compileQuery('(a = 1 OR b = 2) AND c = 9');
    expect(records.filter(p2).map((r) => r.id)).toEqual(['3']);

    // NOT binds tighter than AND; double NOT works
    const p3 = compileQuery('NOT active = false AND NOT NOT currency IN ["USD", "JPY"]');
    expect(records.filter(p3).map((r) => r.id)).toEqual(['1', '3']);

    // Escaped quotes & backslash + bigint comparison + CONTAINS on array & string
    const p4 = compileQuery('note = "say \\\\"hi\\\\" \\\\\\\\ bye" AND minorUnits >= 1000 AND tags CONTAINS "vip"');
    expect(records.filter(p4).map((r) => r.id)).toEqual(['1']);

    const p5 = compileQuery('meta.score <= -5.5 AND note CONTAINS "refund"');
    expect(records.filter(p5).map((r) => r.id)).toEqual(['2']);

    // Missing nested path safely returns false
    const ast = parseQuery('meta.deep.missing = "x"');
    expect(evaluateQuery(ast, records[0]!)).toBe(false);
  });

  it('throws QuerySyntaxError with accurate line and column on malformed queries', () => {
    const cases = ['', '(a = 1', 'a = 1 trailing', 'a = "unterminated', 'a === 1', 'a IN 123'];
    for (const bad of cases) {
      let caught: unknown;
      try {
        parseQuery(bad);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(QuerySyntaxError);
      const qErr = caught as QuerySyntaxError;
      expect(qErr.line).toBeGreaterThanOrEqual(1);
      expect(qErr.column).toBeGreaterThanOrEqual(1);
    }

    // Multi-line syntax error tracks line >= 2
    let multiErr: unknown;
    try {
      parseQuery('a = 1 AND\\n   b === 2');
    } catch (err) {
      multiErr = err;
    }
    expect(multiErr).toBeInstanceOf(QuerySyntaxError);
    expect((multiErr as QuerySyntaxError).line).toBe(2);
    expect((multiErr as QuerySyntaxError).column).toBeGreaterThanOrEqual(4);
  });

  it('provides opaque base64url keyset pagination immune to insertions between pages', () => {
    interface Row extends Record<string, unknown> {
      id: string;
      createdAt: number;
      region: string;
    }

    const baseRows: Row[] = [
      { id: 'r1', createdAt: 100, region: 'eu' },
      { id: 'r2', createdAt: 200, region: 'eu' },
      { id: 'r3', createdAt: 200, region: 'eu' },
      { id: 'r4', createdAt: 300, region: 'eu' },
      { id: 'r5', createdAt: 400, region: 'eu' },
      { id: 'r6', createdAt: 500, region: 'us' },
    ];

    const page1 = paginate(baseRows, {
      filter: 'region = "eu"',
      sortBy: 'createdAt',
      order: 'desc',
      limit: 2,
    });
    expect(page1.items.map((r) => r.id)).toEqual(['r5', 'r4']);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();
    expect(page1.nextCursor!).toMatch(/^[A-Za-z0-9_-]+$/);

    // Mutate dataset between page 1 and page 2: insert 2 newer records ahead of page 1!
    const afterInsert: Row[] = [
      { id: 'r-new-1', createdAt: 900, region: 'eu' },
      { id: 'r-new-2', createdAt: 800, region: 'eu' },
      ...baseRows,
    ];

    const page2 = paginate(afterInsert, {
      filter: 'region = "eu"',
      sortBy: 'createdAt',
      order: 'desc',
      limit: 2,
      cursor: page1.nextCursor!,
    });
    // Must continue cleanly from r3, r2 (NO duplicate r4/r5, NO skipped r3!)
    expect(page2.items.map((r) => r.id)).toEqual(['r3', 'r2']);
    expect(page2.hasMore).toBe(true);

    const page3 = paginate(afterInsert, {
      filter: 'region = "eu"',
      sortBy: 'createdAt',
      order: 'desc',
      limit: 2,
      cursor: page2.nextCursor!,
    });
    expect(page3.items.map((r) => r.id)).toEqual(['r1']);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextCursor).toBeNull();

    // Exact multiple of limit still sets hasMore=false on last page
    const exactPage = paginate(baseRows.slice(0, 2), { sortBy: 'createdAt', order: 'asc', limit: 2 });
    expect(exactPage.hasMore).toBe(false);
    expect(exactPage.nextCursor).toBeNull();

    // Corrupted cursor throws
    expect(() => paginate(baseRows, { sortBy: 'createdAt', limit: 2, cursor: '!!!not-valid!!!' })).toThrow();
  });
});
`;

const H6_PROMPT = `Integrate H1 (DAG scheduler), H2 (Event-sourced double-entry Ledger + FX), H4 (OptimisticAccountStore + CircuitBreaker), and H5 (Query DSL) into a transactional cross-account FX settlement saga and high-throughput audit pipeline in \`src/saga.ts\`.

### Contract & Requirements
- Import shared types and errors from \`./contracts\` (do NOT modify \`src/contracts.ts\` or \`fixtures/legacy-events.json\`).
- Export the following symbols from \`src/saga.ts\`:
  1. \`class SettlementSagaCoordinator\`:
     - \`constructor(deps: { ledger: Ledger; accountStore: OptimisticAccountStore; circuitBreaker: CircuitBreaker; clock: Clock })\`
     - \`executeSettlement(request: SagaSettlementRequest): Promise<SagaSettlementResult>\`:
       - Compute \`targetMinorUnits = convertCurrency(request.sourceMinorUnits, request.rateNumerator, request.rateDenominator)\`.
       - Orchestrate the settlement using \`executeDag\` from \`./dag\` with 4 sequential dependent steps:
         1. \`reserve-source\`: debit \`request.fromAccount\` by \`-request.sourceMinorUnits\` in \`accountStore\` (using \`getAccount\` + \`updateBalance\`). Compensate: credit \`request.fromAccount\` back by \`+request.sourceMinorUnits\`.
         2. \`post-ledger\`: post balanced double-entry transaction to \`ledger\` (with \`idempotencyKey: request.idempotencyKey\`, \`metadata: request.metadata\`, and \`fxClearing\` when \`sourceCurrency !== targetCurrency\`: debit \`fromAccount\` / credit \`clearingAccount\` in \`sourceCurrency\`, debit \`clearingAccount\` / credit \`toAccount\` in \`targetCurrency\`; when currencies match, debit \`fromAccount\` / credit \`toAccount\`). Record event ID in \`committedEventIds\`. Compensate: post an append-only reversing balanced transaction to \`ledger\` with \`idempotencyKey: \`\${request.idempotencyKey}:compensate\`\` (negating every entry's \`minorUnits\`), recording its event ID in \`compensationEventIds\`.
         3. \`external-settlement\`: execute \`circuitBreaker.execute(() => request.settleExternal({ idempotencyKey: request.idempotencyKey, amountMinorUnits: targetMinorUnits, currency: request.targetCurrency }))\` returning \`settlementRef\`.
         4. \`credit-target\`: credit \`request.toAccount\` by \`+targetMinorUnits\` in \`accountStore\`. Compensate: debit \`request.toAccount\` by \`-targetMinorUnits\`.
       - On success: return \`{ status: 'COMMITTED', settlementRef, committedEventIds, compensationEventIds: [] }\`.
       - On \`DagExecutionError\`: return \`{ status: 'COMPENSATED', committedEventIds, compensationEventIds, error: err.cause }\`.
     - \`exportAuditNdjson(filter?: string): string\`:
       - Maps \`ledger.getEvents()\` to deterministic queryable objects \`{ id, sequence, timestamp, idempotencyKey, metadata, entries, prevHash, hash }\`.
       - Filters with \`compileQuery(filter)\` when \`filter\` is provided, sorts ascending by \`sequence\`, and returns \`canonicalJson(row)\` lines joined by \`'\\n'\` (or \`''\` if empty).
  2. \`runAuditPipeline(events: readonly LedgerEvent[], filter: string): { verifiedCount: number; matched: LedgerEvent[] }\`:
     - Verifies the full SHA-256 hash chain of \`events\` (throwing \`InvalidHashChainError\` if tampered!), compiles \`filter\` ONCE via \`compileQuery(filter)\`, and returns \`{ verifiedCount: events.length, matched }\`.
- **PERFORMANCE INVARIANT**: Ingesting 10,000 double-entry events into \`Ledger\`, verifying the full 10,000-event hash chain, and running \`runAuditPipeline(events, 'sequence >= 5000 AND metadata.region = "eu"')\` MUST complete in **< 500ms**!
- Keep ALL H1–H5 hidden tests passing! No explicit \`any\`, \`eval\`, \`new Function\`, or wall-clock calls in \`src/concurrency.ts\`.`;

const H6_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { ManualClock } from '../src/clock';
import { CircuitBreaker, OptimisticAccountStore } from '../src/concurrency';
import { CircuitOpenError, InvalidHashChainError } from '../src/contracts';
import { Ledger } from '../src/ledger';
import { runAuditPipeline, SettlementSagaCoordinator } from '../src/saga';

describe('H6 hidden: transactional FX saga, NDJSON audit, and 10k-event perf invariant', () => {
  it('commits cross-currency FX settlement end-to-end and exports filtered canonical NDJSON', async () => {
    const clock = new ManualClock(1_700_000_000_000);
    const ledger = new Ledger(clock);
    const store = new OptimisticAccountStore();
    store.createAccount('alice-usd', 'USD', 10_000n);
    store.createAccount('bob-eur', 'EUR', 1_000n);

    const cb = new CircuitBreaker({
      clock,
      failureRateThreshold: 0.5,
      minSamples: 2,
      windowMs: 1_000,
      cooldownMs: 5_000,
      halfOpenMaxProbes: 1,
    });

    const saga = new SettlementSagaCoordinator({ ledger, accountStore: store, circuitBreaker: cb, clock });
    const res = await saga.executeSettlement({
      idempotencyKey: 'saga-commit-1',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD',
      targetCurrency: 'EUR',
      sourceMinorUnits: 1005n,
      rateNumerator: 1n,
      rateDenominator: 2n,
      clearingAccount: 'fx:clearing',
      metadata: { region: 'eu', channel: 'swift' },
      settleExternal: async (details) => {
        expect(details.currency).toBe('EUR');
        expect(details.amountMinorUnits).toBe(502n);
        return 'EXT-REF-001';
      },
    });

    expect(res.status).toBe('COMMITTED');
    expect(res.settlementRef).toBe('EXT-REF-001');
    expect(res.committedEventIds.length).toBe(1);
    expect(res.compensationEventIds.length).toBe(0);
    expect(store.getAccount('alice-usd')?.balance).toBe(8_995n);
    expect(store.getAccount('bob-eur')?.balance).toBe(1_502n);
    expect(ledger.getBalance('alice-usd', 'USD')).toBe(-1_005n);
    expect(ledger.getBalance('bob-eur', 'EUR')).toBe(502n);
    expect(() => ledger.verifyChain()).not.toThrow();

    const ndjson = saga.exportAuditNdjson('metadata.region = "eu" AND metadata.channel = "swift"');
    const lines = ndjson.split('\\n').filter(Boolean);
    expect(lines.length).toBe(1);
    const parsed = JSON.parse(lines[0]!) as { idempotencyKey: string; sequence: number };
    expect(parsed.idempotencyKey).toBe('saga-commit-1');
    expect(parsed.sequence).toBe(1);
  });

  it('compensates ledger (append-only reversal) and restores account balances when external settlement fails or circuit opens', async () => {
    const clock = new ManualClock(1_700_000_000_000);
    const ledger = new Ledger(clock);
    const store = new OptimisticAccountStore();
    store.createAccount('alice-usd', 'USD', 5_000n);
    store.createAccount('bob-eur', 'EUR', 2_000n);

    const cb = new CircuitBreaker({
      clock,
      failureRateThreshold: 0.5,
      minSamples: 2,
      windowMs: 1_000,
      cooldownMs: 5_000,
      halfOpenMaxProbes: 1,
    });

    const saga = new SettlementSagaCoordinator({ ledger, accountStore: store, circuitBreaker: cb, clock });

    // Failure #1 -> external settlement throws
    const fail1 = await saga.executeSettlement({
      idempotencyKey: 'saga-fail-1',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD',
      targetCurrency: 'EUR',
      sourceMinorUnits: 1_000n,
      rateNumerator: 9n,
      rateDenominator: 10n,
      clearingAccount: 'fx:clearing',
      metadata: { region: 'us' },
      settleExternal: async () => {
        throw new Error('downstream-timeout');
      },
    });

    expect(fail1.status).toBe('COMPENSATED');
    expect(fail1.committedEventIds.length).toBe(1);
    expect(fail1.compensationEventIds.length).toBe(1);
    expect(store.getAccount('alice-usd')?.balance).toBe(5_000n);
    expect(store.getAccount('bob-eur')?.balance).toBe(2_000n);
    expect(ledger.getBalance('alice-usd', 'USD')).toBe(0n);
    expect(ledger.getBalance('bob-eur', 'EUR')).toBe(0n);
    expect(ledger.getEvents().length).toBe(2);
    expect(() => ledger.verifyChain()).not.toThrow();

    // Failure #2 trips circuit OPEN
    await saga.executeSettlement({
      idempotencyKey: 'saga-fail-2',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD',
      targetCurrency: 'EUR',
      sourceMinorUnits: 1_000n,
      rateNumerator: 9n,
      rateDenominator: 10n,
      clearingAccount: 'fx:clearing',
      settleExternal: async () => {
        throw new Error('downstream-503');
      },
    });
    expect(cb.getState()).toBe('OPEN');

    // Attempt #3 short-circuits via CircuitOpenError and still compensates cleanly
    let externalCalled = false;
    const fail3 = await saga.executeSettlement({
      idempotencyKey: 'saga-fail-3',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD',
      targetCurrency: 'EUR',
      sourceMinorUnits: 500n,
      rateNumerator: 9n,
      rateDenominator: 10n,
      clearingAccount: 'fx:clearing',
      settleExternal: async () => {
        externalCalled = true;
        return 'SHOULD-NOT-RUN';
      },
    });
    expect(externalCalled).toBe(false);
    expect(fail3.status).toBe('COMPENSATED');
    expect(fail3.error).toBeInstanceOf(CircuitOpenError);
    expect(store.getAccount('alice-usd')?.balance).toBe(5_000n);
    expect(store.getAccount('bob-eur')?.balance).toBe(2_000n);
    expect(ledger.getBalance('alice-usd', 'USD')).toBe(0n);
    expect(() => ledger.verifyChain()).not.toThrow();
  });

  it('ingests, hash-chain verifies, and query-filters 10,000 ledger events in under 500ms', () => {
    const clock = new ManualClock(1_700_000_000_000);
    const ledger = new Ledger(clock);
    const regions = ['us', 'eu', 'apac', 'latam'] as const;

    const started = performance.now();
    for (let i = 0; i < 10_000; i += 1) {
      clock.advance(1);
      ledger.post({
        idempotencyKey: \`perf-\${i}\`,
        entries: [
          { account: 'src', currency: 'USD', minorUnits: -100n },
          { account: \`dst-\${i % 10}\`, currency: 'USD', minorUnits: 100n },
        ],
        metadata: { region: regions[i % 4] },
      });
    }

    const events = ledger.getEvents();
    const audit = runAuditPipeline(events, 'sequence >= 5000 AND metadata.region = "eu"');
    const elapsedMs = performance.now() - started;

    expect(audit.verifiedCount).toBe(10_000);
    // sequence 5000..10000 => i = 4999..9999 (5001 events); region === 'eu' when i % 4 === 1 => 1250 matches
    expect(audit.matched.length).toBe(1_250);
    expect(elapsedMs).toBeLessThan(500);

    // Tampered event in runAuditPipeline must throw InvalidHashChainError
    const tampered = events.slice(0, 10).map((e, idx) => (idx === 5 ? { ...e, hash: '0'.repeat(64) } : e));
    expect(() => runAuditPipeline(tampered, 'sequence >= 1')).toThrow(InvalidHashChainError);
  });
});
`;

export const HARD_TASKS_PART2: readonly HardTaskSpec[] = [
  {
    id: 'h4-optimistic-locking-and-circuit-breaker',
    step: 4,
    title: 'Optimistic Locking, Deadlock-Free Transfers & Clock Circuit Breaker',
    prompt: H4_PROMPT,
    forbiddenPaths: PROTECTED_PATHS,
    hiddenTestCode: H4_HIDDEN_TESTS,
  },
  {
    id: 'h5-query-dsl-parser-and-keyset-pagination',
    step: 5,
    title: 'Recursive-Descent Query DSL Parser & Keyset Pagination',
    prompt: H5_PROMPT,
    forbiddenPaths: PROTECTED_PATHS,
    hiddenTestCode: H5_HIDDEN_TESTS,
  },
  {
    id: 'h6-transactional-saga-and-perf-audit',
    step: 6,
    title: 'Transactional FX Settlement Saga & 10k-Event Perf Audit',
    prompt: H6_PROMPT,
    forbiddenPaths: PROTECTED_PATHS,
    hiddenTestCode: H6_HIDDEN_TESTS,
  },
];
