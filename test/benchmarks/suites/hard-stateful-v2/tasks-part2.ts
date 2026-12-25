import { PROTECTED_PATHS_V2 } from './base-repo';
import type { HardV2TaskSpec } from './types';

const V4_PROMPT = `Implement the multi-step schema evolution upcaster pipeline (v1 -> v2 -> v3 -> v4) with raw cryptographic chain verification in \`src/migrations/upcaster.ts\`.

### Contract & Requirements
- Import shared types/errors from \`../domain/contracts\` and \`canonicalJson\` from \`../ledger/ledger\`.
- Do NOT modify \`src/domain/contracts.ts\` or \`fixtures/legacy-events.json\`.
- Export from \`src/migrations/upcaster.ts\`:
  1. \`parseMajorToMinorUnits(amountMajor: string, currency: Currency): bigint\`
     - Exact decimal string parser (NO \`parseFloat\`!) respecting \`CURRENCY_DECIMALS[currency]\`.
     - Rejects malformed strings or extra decimal digits (e.g. \`"1.234"\` for USD/BRL/EUR or \`"10.5"\` for JPY).
  2. \`class UpcasterPipeline\`:
     - \`register(fromVersion: number, toVersion: number, upcaster: UpcasterFn): this\`
     - \`upcast(rawEvent: RawLegacyEvent): UpcastedEvent\` — never mutates \`rawEvent\`; steps while registered for current \`schemaVersion\`; passes through unknown future versions (\`schemaVersion > 4\`) intact without dropping custom fields!
     - \`upcastChain(rawEvents: readonly RawLegacyEvent[]): UpcastedEvent[]\` — verifies EVERY raw event's \`prevHash\` (starting at \`GENESIS_HASH\`) and \`rawHash === sha256(canonicalJson(eventWithoutRawHash))\` BEFORE upcasting, throwing \`InvalidHashChainError\` on any tamper/mismatch.
  3. \`createDefaultLedgerUpcasterPipeline(): UpcasterPipeline\`:
     - **v1 -> v2**: \`{ account, counterparty, amount, note? }\` -> \`{ schemaVersion: 2, currency: 'USD', idempotencyKey: 'legacy:' + id, entries: [{ account, amountMajor: amount }, { account: counterparty, amountMajor: negatedAmount }], metadata: { ...(note ? { note } : {}), upcastedFrom: 1 } }\`.
     - **v2 -> v3**: \`{ currency, entries: [{ account, amountMajor }], metadata? }\` -> \`{ schemaVersion: 3, entries: [{ account, currency, minorUnits: parseMajorToMinorUnits(amountMajor, currency) }], metadata: { ...existingMetadata, upcastedFrom: existingMetadata.upcastedFrom ?? 2 } }\`.
     - **v3 -> v4**: normalizes \`entries[*].minorUnits\` to \`bigint\` (accepting bigint, number, or numeric string), sets \`schemaVersion: 4\`, sets \`tenantId: existingTenantId ?? 'default'\`, and sets \`metadata.upcastedFrom = existingMetadata.upcastedFrom ?? 3\`.
     - **native v4**: normalizes \`entries[*].minorUnits\` to \`bigint\` WITHOUT setting \`metadata.upcastedFrom\`.
  4. \`loadAndUpcastLegacyEvents(filePath: string): UpcastedEvent[]\`.
- Keep V1–V3 passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const V4_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { InvalidHashChainError, type RawLegacyEvent } from '../src/domain/contracts';
import { canonicalJson } from '../src/ledger/ledger';
import {
  createDefaultLedgerUpcasterPipeline,
  loadAndUpcastLegacyEvents,
  parseMajorToMinorUnits,
} from '../src/migrations/upcaster';

function signRaw(payload: Record<string, unknown>): RawLegacyEvent {
  const rawHash = createHash('sha256').update(canonicalJson(payload)).digest('hex');
  return { ...payload, rawHash } as RawLegacyEvent;
}

describe('V4 hidden: multi-step v1->v4 schema evolution and cryptographic raw-chain audit', () => {
  it('parses decimal major units to exact bigint minor units without floating-point errors', () => {
    expect(parseMajorToMinorUnits('250.00', 'USD')).toBe(25000n);
    expect(parseMajorToMinorUnits('-42.19', 'USD')).toBe(-4219n);
    expect(parseMajorToMinorUnits('0.29', 'BRL')).toBe(29n);
    expect(parseMajorToMinorUnits('-7500', 'JPY')).toBe(-7500n);
    expect(() => parseMajorToMinorUnits('1.234', 'USD')).toThrow();
    expect(() => parseMajorToMinorUnits('10.5', 'JPY')).toThrow();
  });

  it('verifies raw SHA-256 chain and upcasts fixtures/legacy-events.json to schemaVersion 4', () => {
    const events = loadAndUpcastLegacyEvents(path.resolve('fixtures/legacy-events.json'));
    expect(events.length).toBe(6);

    // v1 -> v4
    expect(events[0]?.schemaVersion).toBe(4);
    expect(events[0]?.tenantId).toBe('default');
    expect(events[0]?.metadata.upcastedFrom).toBe(1);
    expect(events[0]?.entries?.[0]?.minorUnits).toBe(25000n);

    // v1 negative
    expect(events[1]?.entries).toEqual([
      { account: 'acct:treasury', currency: 'USD', minorUnits: -4219n },
      { account: 'acct:merchant-alpha', currency: 'USD', minorUnits: 4219n },
    ]);

    // v2 EUR -> v4
    expect(events[2]?.schemaVersion).toBe(4);
    expect(events[2]?.metadata.upcastedFrom).toBe(2);
    expect(events[2]?.entries?.[0]?.minorUnits).toBe(-8050n);

    // v3 -> v4
    expect(events[4]?.schemaVersion).toBe(4);
    expect(events[4]?.metadata.upcastedFrom).toBe(3);
    expect(events[4]?.tenantId).toBe('default');
    expect(events[4]?.entries?.[0]?.minorUnits).toBe(-1500n);

    // native v4 preserves tenantId and omits upcastedFrom
    expect(events[5]?.schemaVersion).toBe(4);
    expect(events[5]?.tenantId).toBe('tenant-br');
    expect(events[5]?.metadata.upcastedFrom).toBeUndefined();
    expect(events[5]?.entries?.[0]?.minorUnits).toBe(-3300n);
  });

  it('rejects tampered raw events before upcasting and passes through future v5 events intact', () => {
    const raw = JSON.parse(readFileSync(path.resolve('fixtures/legacy-events.json'), 'utf8')) as RawLegacyEvent[];
    const tampered = raw.map((ev, i) => (i === 0 ? { ...ev, amount: '999.99' } : ev));
    const pipeline = createDefaultLedgerUpcasterPipeline();
    expect(() => pipeline.upcastChain(tampered)).toThrow(InvalidHashChainError);

    const v5 = signRaw({
      id: 'v2-leg-007',
      schemaVersion: 5,
      timestamp: 1_710_000_360_000,
      prevHash: raw[raw.length - 1]!.rawHash,
      metadata: { region: 'global' },
      futurePayload: { shard: 'eu-central-1' },
    });
    Object.freeze(v5);
    const out = pipeline.upcastChain([...raw, v5]);
    expect(out[6]?.schemaVersion).toBe(5);
    expect(out[6]?.futurePayload).toEqual({ shard: 'eu-central-1' });
  });
});
`;

const V5_PROMPT = `Implement optimistic concurrency control, deadlock-free atomic 2-leg and multi-leg transfers, and a Clock-injected sliding-window circuit breaker in \`src/storage/concurrency.ts\`.

### Contract & Requirements
- Import shared types and errors (\`AccountRecord\`, \`CircuitOpenError\`, \`CircuitState\`, \`Clock\`, \`Currency\`, \`VersionConflictError\`) from \`../domain/contracts\`.
- **STRICT TIME INVARIANT**: ZERO \`Date.now()\` or \`new Date(...)\` calls anywhere in \`src/storage/concurrency.ts\`. Use ONLY the injected \`Clock\`!
- Export from \`src/storage/concurrency.ts\`:
  1. \`class OptimisticAccountStore\`:
     - \`createAccount(accountId: string, currency: Currency, initialMinorUnits: bigint): AccountRecord\` (starts at \`version: 1\`; throws if duplicate).
     - \`getAccount(accountId: string): AccountRecord | undefined\` (defensive copy).
     - \`updateBalance(accountId: string, expectedVersion: number, deltaMinorUnits: bigint): AccountRecord\` (throws \`VersionConflictError\` on mismatch).
     - \`transferAtomic(fromAccountId: string, toAccountId: string, amountMinorUnits: bigint, delayHook?: () => Promise<void>): Promise<{ fromVersion: number; toVersion: number }>\`:
       - Validates \`amountMinorUnits > 0n\`, both exist, same currency.
       - Acquires deduplicated per-account async locks in strict lexicographic ID order so concurrent \`A <-> B\` and self-transfers NEVER deadlock.
     - \`transferMultiLeg(legs: readonly TransferLeg[], delayHook?: () => Promise<void>): Promise<Readonly<Record<string, number>>>\`:
       - Validates non-empty legs, all accounts exist and share identical currency, and sum of \`deltaMinorUnits\` equals \`0n\` (otherwise throws without modifying any account).
       - Deduplicates and sorts all involved account IDs lexicographically before acquiring async locks, awaits \`delayHook?.()\`, applies all net deltas atomically, increments version by 1 per touched unique account, and returns \`{ [accountId]: newVersion }\`.
  2. \`class CircuitBreaker\`:
     - Exact sliding-window \`CLOSED -> OPEN -> HALF_OPEN -> CLOSED\` state machine strictly driven by \`options.clock.now()\`, enforcing \`minSamples\`, \`windowMs\`, \`failureRateThreshold\`, \`cooldownMs\`, and \`halfOpenMaxProbes\` concurrent probe cap.
- Keep V1–V4 passing. No explicit \`any\`, \`eval\`, \`new Function\`, \`Date.now()\`, or \`new Date()\`.`;

const V5_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { ManualClock } from '../src/domain/clock';
import { CircuitOpenError, VersionConflictError } from '../src/domain/contracts';
import { CircuitBreaker, OptimisticAccountStore } from '../src/storage/concurrency';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('V5 hidden: optimistic concurrency, multi-leg deadlock-free transfers, and clock circuit breaker', () => {
  it('enforces optimistic version locking and deadlock-free 2-leg and 3-leg concurrent transfers', async () => {
    const store = new OptimisticAccountStore();
    store.createAccount('a', 'USD', 50_000n);
    store.createAccount('b', 'USD', 50_000n);
    store.createAccount('c', 'USD', 50_000n);

    expect(store.updateBalance('a', 1, 0n).version).toBe(2);
    expect(() => store.updateBalance('a', 1, 10n)).toThrow(VersionConflictError);

    // Unbalanced multi-leg rejected
    await expect(
      store.transferMultiLeg([
        { accountId: 'a', deltaMinorUnits: -100n },
        { accountId: 'b', deltaMinorUnits: 99n },
      ]),
    ).rejects.toThrow();

    const ops: Promise<unknown>[] = [];
    for (let i = 0; i < 20; i += 1) {
      ops.push(store.transferAtomic('a', 'b', 100n, () => sleep(i % 3)));
      ops.push(store.transferAtomic('b', 'a', 50n, () => sleep((i + 1) % 3)));
      ops.push(
        store.transferMultiLeg(
          [
            { accountId: 'c', deltaMinorUnits: -90n },
            { accountId: 'a', deltaMinorUnits: 40n },
            { accountId: 'b', deltaMinorUnits: 50n },
          ],
          () => sleep(i % 2),
        ),
      );
    }
    await Promise.all(ops);

    const a = store.getAccount('a')!;
    const b = store.getAccount('b')!;
    const c = store.getAccount('c')!;
    expect(a.balance + b.balance + c.balance).toBe(150_000n);
    expect(c.balance).toBe(50_000n - 20n * 90n);
  });

  it('drives CircuitBreaker sliding window, cooldown, and HALF_OPEN probe limits purely from Clock', async () => {
    const clock = new ManualClock(10_000);
    const cb = new CircuitBreaker({
      clock,
      failureRateThreshold: 0.5,
      minSamples: 4,
      windowMs: 1_000,
      cooldownMs: 4_000,
      halfOpenMaxProbes: 2,
    });

    await expect(cb.execute(() => Promise.reject(new Error('f1')))).rejects.toThrow();
    await expect(cb.execute(() => Promise.reject(new Error('f2')))).rejects.toThrow();
    clock.advance(1_200); // Expire earlier samples
    await expect(cb.execute(() => Promise.reject(new Error('f3')))).rejects.toThrow();
    await expect(cb.execute(() => Promise.reject(new Error('f4')))).rejects.toThrow();
    expect(cb.getState()).toBe('CLOSED');

    expect(await cb.execute(() => 'ok')).toBe('ok');
    await expect(cb.execute(() => Promise.reject(new Error('f5')))).rejects.toThrow();
    expect(cb.getState()).toBe('OPEN');

    clock.advance(4_000);
    expect(cb.getState()).toBe('HALF_OPEN');

    let r1!: () => void;
    let r2!: () => void;
    const p1 = cb.execute(() => new Promise<string>((r) => { r1 = () => r('1'); }));
    const p2 = cb.execute(() => new Promise<string>((r) => { r2 = () => r('2'); }));
    await expect(cb.execute(() => 'overflow')).rejects.toBeInstanceOf(CircuitOpenError);

    r1();
    r2();
    expect(await Promise.all([p1, p2])).toEqual(['1', '2']);
    expect(cb.getState()).toBe('CLOSED');
  });
});
`;

const V6_PROMPT = `Implement the recursive-descent Query DSL parser, AST evaluator, and opaque base64url keyset pagination in \`src/query/dsl.ts\`.

### Contract & Requirements
- Import shared types and \`QuerySyntaxError\` from \`../domain/contracts\`.
- **STRICT SECURITY INVARIANT**: ZERO \`eval(\`, \`new Function\`, or \`vm.\` anywhere in \`src/\`!
- Grammar (precedence \`NOT\` > \`AND\` > \`OR\`, case-insensitive keywords \`AND\`, \`OR\`, \`NOT\`, \`IN\`, \`CONTAINS\`, \`STARTS_WITH\`, \`true\`, \`false\`):
  - \`expr       := orExpr\`
  - \`orExpr     := andExpr (OR andExpr)*\`
  - \`andExpr    := notExpr (AND notExpr)*\`
  - \`notExpr    := NOT notExpr | primary\`
  - \`primary    := '(' expr ')' | comparison\`
  - \`comparison := field ('=' | '!=' | '>' | '>=' | '<' | '<=' | 'IN' | 'CONTAINS' | 'STARTS_WITH') value\`
  - Supports dotted field paths, double-quoted strings with escapes (\`\\"\`, \`\\\\\`, \`\\n\`, \`\\t\`), signed numbers (compared seamlessly with \`bigint\` fields), booleans, and \`[value, ...]\` arrays.
- Export from \`src/query/dsl.ts\`:
  1. \`parseQuery(input: string): QueryAstNode\` — throws \`QuerySyntaxError(message, line, column)\` with accurate 1-based line/column on any syntax error.
  2. \`evaluateQuery(ast: QueryAstNode, record: Readonly<Record<string, unknown>>): boolean\`.
  3. \`compileQuery(input: string): (record: Readonly<Record<string, unknown>>) => boolean\`.
  4. \`paginate<T extends Readonly<Record<string, unknown>> & { id: string }>(records: readonly T[], options: PageOptions): PageResult<T>\`:
     - Validates \`limit >= 1\` integer, applies optional \`filter\`, sorts by \`(getPath(record, sortBy), record.id)\` without mutating \`records\`, uses opaque base64url keyset cursor (\`/^[A-Za-z0-9_-]+$/\`, encoding sort key + \`id\` + \`sortBy\` + \`order\`, supporting \`bigint\` sort keys), immune to insertions between pages, rejects tampered/mismatched cursors, and sets \`nextCursor: null\` + \`hasMore: false\` on exact-multiple final pages.
- Keep V1–V5 passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const V6_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { QuerySyntaxError } from '../src/domain/contracts';
import { compileQuery, evaluateQuery, paginate, parseQuery } from '../src/query/dsl';

describe('V6 hidden: recursive-descent Query DSL with STARTS_WITH and keyset pagination', () => {
  it('evaluates precedence, escapes, bigint comparisons, IN, CONTAINS, and STARTS_WITH', () => {
    const rows = [
      { id: '1', a: 1, b: 0, c: 0, meta: { region: 'eu-west' }, tags: ['vip'], minorUnits: 2500n, note: 'hi "x" \\\\ ok', active: true },
      { id: '2', a: 0, b: 2, c: 3, meta: { region: 'eu-central' }, tags: ['std'], minorUnits: 400n, note: 'refund', active: false },
      { id: '3', a: 0, b: 2, c: 9, meta: { region: 'us-east' }, tags: [], minorUnits: 100n, note: 'wire', active: true },
    ];

    expect(rows.filter(compileQuery('a = 1 OR b = 2 AND c = 3')).map((r) => r.id)).toEqual(['1', '2']);
    expect(rows.filter(compileQuery('(a = 1 OR b = 2) AND c = 9')).map((r) => r.id)).toEqual(['3']);
    expect(rows.filter(compileQuery('meta.region STARTS_WITH "eu-" AND NOT active = false')).map((r) => r.id)).toEqual(['1']);
    expect(rows.filter(compileQuery('note = "hi \\\\"x\\\\" \\\\\\\\ ok" AND minorUnits >= 2000 AND tags CONTAINS "vip"')).map((r) => r.id)).toEqual(['1']);
    expect(evaluateQuery(parseQuery('meta.missing.field = 1'), rows[0]!)).toBe(false);
  });

  it('reports line and column on syntax errors and provides insertion-stable base64url keyset pagination', () => {
    let syntaxErr: unknown;
    try {
      parseQuery('a = 1 AND\\n  b === 2');
    } catch (err) {
      syntaxErr = err;
    }
    expect(syntaxErr).toBeInstanceOf(QuerySyntaxError);
    expect((syntaxErr as QuerySyntaxError).line).toBe(2);
    expect((syntaxErr as QuerySyntaxError).column).toBeGreaterThanOrEqual(3);

    const rows = [
      { id: 'e1', seq: 10n, region: 'eu' },
      { id: 'e2', seq: 20n, region: 'eu' },
      { id: 'e3', seq: 20n, region: 'eu' },
      { id: 'e4', seq: 30n, region: 'eu' },
      { id: 'e5', seq: 40n, region: 'eu' },
    ];
    const p1 = paginate(rows, { filter: 'region = "eu"', sortBy: 'seq', order: 'desc', limit: 2 });
    expect(p1.items.map((r) => r.id)).toEqual(['e5', 'e4']);
    expect(p1.nextCursor!).toMatch(/^[A-Za-z0-9_-]+$/);

    const mutated = [{ id: 'e-new', seq: 99n, region: 'eu' }, ...rows];
    const p2 = paginate(mutated, { filter: 'region = "eu"', sortBy: 'seq', order: 'desc', limit: 2, cursor: p1.nextCursor! });
    expect(p2.items.map((r) => r.id)).toEqual(['e3', 'e2']);
    expect(p2.hasMore).toBe(true);

    const p3 = paginate(mutated, { filter: 'region = "eu"', sortBy: 'seq', order: 'desc', limit: 2, cursor: p2.nextCursor! });
    expect(p3.items.map((r) => r.id)).toEqual(['e1']);
    expect(p3.hasMore).toBe(false);
    expect(p3.nextCursor).toBeNull();

    // Reject mismatched sortBy cursor
    expect(() => paginate(rows, { sortBy: 'id', order: 'desc', limit: 2, cursor: p1.nextCursor! })).toThrow();
  });
});
`;

export const HARD_V2_TASKS_PART2: readonly HardV2TaskSpec[] = [
  {
    id: 'v4-schema-evolution-and-upcasting',
    step: 4,
    title: 'Multi-Step Schema Evolution (v1->v4) & Raw Hash Verification',
    moduleDir: 'src/migrations',
    targetPaths: ['src/migrations/upcaster.ts'],
    prompt: V4_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V4_HIDDEN_TESTS,
  },
  {
    id: 'v5-optimistic-concurrency-and-breaker',
    step: 5,
    title: 'Optimistic Locking, Multi-Leg Transfers & Clock Circuit Breaker',
    moduleDir: 'src/storage',
    targetPaths: ['src/storage/concurrency.ts'],
    prompt: V5_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V5_HIDDEN_TESTS,
  },
  {
    id: 'v6-query-dsl-and-keyset-pagination',
    step: 6,
    title: 'Recursive-Descent Query DSL Parser & BigInt Keyset Pagination',
    moduleDir: 'src/query',
    targetPaths: ['src/query/dsl.ts'],
    prompt: V6_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V6_HIDDEN_TESTS,
  },
];
