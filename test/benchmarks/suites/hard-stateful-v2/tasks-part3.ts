import { PROTECTED_PATHS_V2 } from './base-repo';
import type { HardV2TaskSpec } from './types';

const V7_PROMPT = `Implement the deterministic API dispatcher with RFC-7807 \`ProblemDetails\` error contracts, \`Idempotency-Key\` enforcement, keyset pagination, and Clock-driven token-bucket rate limiting in \`src/api/router.ts\`.

### Contract & Requirements
- Import shared types (\`ApiRequest\`, \`ApiResponse\`, \`Clock\`, \`ProblemDetails\`, etc.) from \`../domain/contracts\`, \`isSupportedCurrency\` from \`../domain/money\`, \`Ledger\` from \`../ledger/ledger\`, \`paginate\` from \`../query/dsl\`, and \`OptimisticAccountStore\` from \`../storage/concurrency\`.
- **STRICT TIME INVARIANT**: ZERO \`Date.now()\` or \`new Date(...)\` calls in \`src/api/router.ts\`. Use ONLY \`deps.clock.now()\`!
- Implement \`class LedgerApiRouter\`:
  1. **Rate limiting** (when \`deps.rateLimit\` is provided, token bucket per \`headers['x-client-id'] ?? 'anonymous'\` refilled smoothly via \`clock.now()\`):
     - If tokens < 1, return \`status: 429\`, \`headers: { 'content-type': 'application/problem+json', 'retry-after': String(Math.ceil(waitSec)) }\`, and \`ProblemDetails\` with \`code: 'RATE_LIMITED'\`.
  2. **Supported endpoints**:
     - \`GET /v1/health\` -> \`200\` \`{ status: 'ok', eventCount: ledger.getEvents().length }\`.
     - \`POST /v1/accounts\` -> body \`{ accountId: string, currency: Currency, initialMinorUnits: string | bigint | number }\`:
       - Validates required fields & supported currency (400 \`VALIDATION_ERROR\`), creates account (409 \`ACCOUNT_CONFLICT\` if duplicate), returns \`201\` with serialized \`{ accountId, currency, balance: record.balance.toString(), version: record.version }\`.
     - \`GET /v1/accounts/:id\` -> \`200\` with serialized account or \`404\` \`ACCOUNT_NOT_FOUND\`.
     - \`POST /v1/transfers\` -> requires header \`idempotency-key\` (case-insensitive lookup; missing -> \`400\` \`MISSING_IDEMPOTENCY_KEY\`), body \`{ fromAccount, toAccount, currency, amountMinorUnits }\`:
       - Validates positive integer \`amountMinorUnits\` and existing same-currency accounts (\`422\` \`UNPROCESSABLE_TRANSFER\` on invalid/cross-currency/missing).
       - Executes \`accountStore.transferAtomic(...)\` AND posts balanced entry to \`ledger.post(...)\`.
       - Replaying the identical \`Idempotency-Key\` with identical body returns the cached \`200\` response with header \`'idempotent-replayed': 'true'\` WITHOUT re-executing the transfer; reusing the key with a different body returns \`409\` \`IDEMPOTENCY_CONFLICT\`.
     - \`GET /v1/ledger/events\` -> supports query params \`filter\`, \`sortBy\` (default \`'sequence'\`), \`order\` (default \`'asc'\`), \`limit\` (default \`20\`), \`cursor\`; uses \`paginate\` from \`../query/dsl\`. Invalid filter syntax or invalid cursor returns \`400\` \`INVALID_QUERY\`.
     - Unknown path -> \`404\` \`ROUTE_NOT_FOUND\`.
  3. All error responses MUST return \`headers['content-type'] === 'application/problem+json'\` and body conforming to \`ProblemDetails\` (\`type\`, \`title\`, \`status\`, \`detail\`, \`code\`).
- Keep V1–V6 passing. No explicit \`any\`, \`eval\`, \`new Function\`, \`Date.now()\`, or \`new Date()\`.`;

const V7_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { LedgerApiRouter } from '../src/api/router';
import { ManualClock } from '../src/domain/clock';
import type { ProblemDetails } from '../src/domain/contracts';
import { Ledger } from '../src/ledger/ledger';
import { OptimisticAccountStore } from '../src/storage/concurrency';

describe('V7 hidden: API contracts, RFC-7807 errors, idempotency replay, pagination, and rate limiting', () => {
  it('handles account creation, idempotent transfers, conflict 409, paginated events, and RFC-7807 problem errors', async () => {
    const clock = new ManualClock(1_710_000_000_000);
    const ledger = new Ledger({ clock });
    const accountStore = new OptimisticAccountStore();
    const router = new LedgerApiRouter({ ledger, accountStore, clock });

    const c1 = await router.handle({ method: 'POST', path: '/v1/accounts', body: { accountId: 'a1', currency: 'USD', initialMinorUnits: '5000' } });
    expect(c1.status).toBe(201);
    const dup = await router.handle({ method: 'POST', path: '/v1/accounts', body: { accountId: 'a1', currency: 'USD', initialMinorUnits: '5000' } });
    expect(dup.status).toBe(409);
    expect(dup.headers['content-type']).toBe('application/problem+json');
    expect((dup.body as ProblemDetails).code).toBe('ACCOUNT_CONFLICT');

    await router.handle({ method: 'POST', path: '/v1/accounts', body: { accountId: 'a2', currency: 'USD', initialMinorUnits: '1000' } });

    // Missing Idempotency-Key -> 400
    const noKey = await router.handle({
      method: 'POST',
      path: '/v1/transfers',
      body: { fromAccount: 'a1', toAccount: 'a2', currency: 'USD', amountMinorUnits: '500' },
    });
    expect(noKey.status).toBe(400);
    expect((noKey.body as ProblemDetails).code).toBe('MISSING_IDEMPOTENCY_KEY');

    // Valid transfer + idempotent replay + conflict
    const t1 = await router.handle({
      method: 'POST',
      path: '/v1/transfers',
      headers: { 'Idempotency-Key': 'req-1' },
      body: { fromAccount: 'a1', toAccount: 'a2', currency: 'USD', amountMinorUnits: '500' },
    });
    expect(t1.status).toBe(200);
    expect(accountStore.getAccount('a1')?.balance).toBe(4500n);

    const replay = await router.handle({
      method: 'POST',
      path: '/v1/transfers',
      headers: { 'idempotency-key': 'req-1' },
      body: { fromAccount: 'a1', toAccount: 'a2', currency: 'USD', amountMinorUnits: '500' },
    });
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(accountStore.getAccount('a1')?.balance).toBe(4500n);

    const conflict = await router.handle({
      method: 'POST',
      path: '/v1/transfers',
      headers: { 'Idempotency-Key': 'req-1' },
      body: { fromAccount: 'a1', toAccount: 'a2', currency: 'USD', amountMinorUnits: '999' },
    });
    expect(conflict.status).toBe(409);
    expect((conflict.body as ProblemDetails).code).toBe('IDEMPOTENCY_CONFLICT');

    // Invalid Query DSL -> 400 INVALID_QUERY
    const badQuery = await router.handle({ method: 'GET', path: '/v1/ledger/events', query: { filter: '(bad ===' } });
    expect(badQuery.status).toBe(400);
    expect((badQuery.body as ProblemDetails).code).toBe('INVALID_QUERY');

    // Paginated events
    const list = await router.handle({ method: 'GET', path: '/v1/ledger/events', query: { limit: '10' } });
    expect(list.status).toBe(200);
    expect((list.body as { items: unknown[] }).items.length).toBe(1);
  });

  it('enforces Clock-injected token-bucket rate limits without wall clock', async () => {
    const clock = new ManualClock(0);
    const router = new LedgerApiRouter({
      ledger: new Ledger({ clock }),
      accountStore: new OptimisticAccountStore(),
      clock,
      rateLimit: { capacity: 2, refillPerSec: 1 },
    });

    expect((await router.handle({ method: 'GET', path: '/v1/health', headers: { 'x-client-id': 'c1' } })).status).toBe(200);
    expect((await router.handle({ method: 'GET', path: '/v1/health', headers: { 'x-client-id': 'c1' } })).status).toBe(200);
    const limited = await router.handle({ method: 'GET', path: '/v1/health', headers: { 'x-client-id': 'c1' } });
    expect(limited.status).toBe(429);
    expect((limited.body as ProblemDetails).code).toBe('RATE_LIMITED');

    // Different client unaffected
    expect((await router.handle({ method: 'GET', path: '/v1/health', headers: { 'x-client-id': 'c2' } })).status).toBe(200);

    // Advancing clock refills token
    clock.advance(1_000);
    expect((await router.handle({ method: 'GET', path: '/v1/health', headers: { 'x-client-id': 'c1' } })).status).toBe(200);
  });
});
`;

const V8_PROMPT = `Implement audit hash-chain verification, canonical binary SHA-256 Merkle tree root & inclusion proofs, and deterministic filtered canonical NDJSON audit export in \`src/audit/hash-chain.ts\`.

### Contract & Requirements
- Import shared types (\`AuditChainReport\`, \`GENESIS_HASH\`, \`LedgerEvent\`, \`MerkleInclusionProof\`, \`MerkleProofStep\`) from \`../domain/contracts\`, \`canonicalJson\` from \`../ledger/ledger\`, and \`compileQuery\` from \`../query/dsl\`.
- Merkle Hashing Rules (domain-separated to prevent second-preimage attacks!):
  - Empty leaf list -> return \`GENESIS_HASH\`.
  - Leaf digest: \`sha256("leaf:" + leafHash)\` (lowercase 64-char hex).
  - Internal node digest: \`sha256("node:" + leftDigest + ":" + rightDigest)\`.
  - When a level has an odd number of nodes, duplicate the last node as its right sibling before hashing upward.
- Export from \`src/audit/hash-chain.ts\`:
  1. \`computeMerkleRoot(leafHashes: readonly string[]): string\`
  2. \`buildInclusionProof(leafHashes: readonly string[], leafIndex: number): MerkleInclusionProof\` — throws \`RangeError\` if \`leafIndex\` out of bounds; returns \`{ leafHash, leafIndex, rootHash, steps }\`.
  3. \`verifyInclusionProof(proof: MerkleInclusionProof): boolean\` — recomputes root from \`leafHash\` + \`steps\` using the domain-separated rules and returns \`computedRoot === proof.rootHash\`.
  4. \`auditLedgerChain(events: readonly LedgerEvent[]): AuditChainReport\`:
     - Verifies contiguous 1-based sequence numbers, \`prevHash\` linkage (starting from \`GENESIS_HASH\`), and recomputed event \`hash = sha256(canonicalJson(eventWithoutHash))\`.
     - If valid: returns \`{ valid: true, verifiedCount: events.length, rootHash: computeMerkleRoot(events.map(e => e.hash)), firstBadSequence: null, reason: null }\`.
     - If invalid: does NOT throw — returns \`{ valid: false, verifiedCount: validPrefixCount, rootHash: GENESIS_HASH, firstBadSequence, reason }\` pinpointing the FIRST corrupted event!
  5. \`exportAuditNdjson(events: readonly LedgerEvent[], filter?: string): string\`:
     - Verifies the chain first (throws \`InvalidHashChainError\` if tampered!), filters with \`compileQuery(filter)\` when provided, sorts ascending by \`sequence\`, and joins \`canonicalJson(event)\` lines with \`'\\n'\` (or \`''\` if empty).
- Keep V1–V7 passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const V8_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import {
  auditLedgerChain,
  buildInclusionProof,
  computeMerkleRoot,
  exportAuditNdjson,
  verifyInclusionProof,
} from '../src/audit/hash-chain';
import { ManualClock } from '../src/domain/clock';
import { GENESIS_HASH, InvalidHashChainError } from '../src/domain/contracts';
import { Ledger } from '../src/ledger/ledger';

describe('V8 hidden: Merkle inclusion proofs, audit chain localization, and NDJSON export', () => {
  it('computes domain-separated Merkle roots and verifies inclusion proofs for even and odd leaf counts', () => {
    expect(computeMerkleRoot([])).toBe(GENESIS_HASH);

    const leaves = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64), 'd'.repeat(64), 'e'.repeat(64)];
    const root = computeMerkleRoot(leaves);
    expect(root).toMatch(/^[0-9a-f]{64}$/);

    for (let i = 0; i < leaves.length; i += 1) {
      const proof = buildInclusionProof(leaves, i);
      expect(proof.rootHash).toBe(root);
      expect(verifyInclusionProof(proof)).toBe(true);
      // Tampering with leafHash invalidates proof
      expect(verifyInclusionProof({ ...proof, leafHash: 'f'.repeat(64) })).toBe(false);
    }
    expect(() => buildInclusionProof(leaves, 5)).toThrow();
  });

  it('localizes tampered ledger events accurately and exports verified filtered NDJSON', () => {
    const clock = new ManualClock(1_710_000_000_000);
    const ledger = new Ledger({ clock });
    for (let i = 0; i < 5; i += 1) {
      clock.advance(10);
      ledger.post({
        idempotencyKey: \`aud-\${i}\`,
        entries: [
          { account: 'src', currency: 'USD', minorUnits: -100n },
          { account: 'dst', currency: 'USD', minorUnits: 100n },
        ],
        metadata: { region: i % 2 === 0 ? 'eu' : 'us' },
      });
    }

    const events = ledger.getEvents();
    const okReport = auditLedgerChain(events);
    expect(okReport.valid).toBe(true);
    expect(okReport.verifiedCount).toBe(5);
    expect(okReport.firstBadSequence).toBeNull();
    expect(okReport.rootHash).toBe(computeMerkleRoot(events.map((e) => e.hash)));

    const tampered = events.map((ev, idx) => (idx === 3 ? { ...ev, metadata: { region: 'hacked' } } : ev));
    const badReport = auditLedgerChain(tampered);
    expect(badReport.valid).toBe(false);
    expect(badReport.verifiedCount).toBe(3);
    expect(badReport.firstBadSequence).toBe(4);
    expect(badReport.reason).not.toBeNull();

    const ndjson = exportAuditNdjson(events, 'metadata.region = "eu"');
    expect(ndjson.split('\\n').filter(Boolean).length).toBe(3);
    expect(() => exportAuditNdjson(tampered)).toThrow(InvalidHashChainError);
  });
});
`;

const V9_PROMPT = `Integrate V2 (\`executeDag\`), V3 (\`Ledger\` + \`convertCurrency\`), V5 (\`OptimisticAccountStore\` + \`CircuitBreaker\`), and V8 (\`auditLedgerChain\`) into an idempotent cross-module transactional FX settlement saga coordinator in \`src/saga/coordinator.ts\`.

### Contract & Requirements
- Import shared types from \`../domain/contracts\`, \`executeDag\` from \`../scheduler/dag\`, \`convertCurrency\` & \`Ledger\` from \`../ledger/ledger\`, \`CircuitBreaker\` & \`OptimisticAccountStore\` from \`../storage/concurrency\`, and \`auditLedgerChain\` from \`../audit/hash-chain\`.
- Implement \`class SettlementSagaCoordinator\`:
  - \`constructor(deps: SagaCoordinatorDeps)\`
  - \`executeSettlement(request: SagaSettlementRequest): Promise<SagaSettlementResult>\`:
    1. **Saga idempotency**: if \`request.idempotencyKey\` already completed with \`COMMITTED\` for the identical request parameters (excluding function \`settleExternal\`), return the cached \`COMMITTED\` \`SagaSettlementResult\` without re-executing! If reused with conflicting financial parameters, throw \`IdempotencyConflictError\`.
    2. Compute \`targetMinorUnits = convertCurrency(request.sourceMinorUnits, request.rateNumerator, request.rateDenominator)\`.
    3. Orchestrate 4 sequential steps via \`executeDag\`:
       - \`reserve-source\`: debit \`fromAccount\` by \`-sourceMinorUnits\` in \`accountStore\` (compensate: credit \`+sourceMinorUnits\`).
       - \`post-ledger\`: post balanced transaction to \`ledger\` (with \`fxClearing\` when currencies differ; compensate: post append-only reversing balanced transaction with \`idempotencyKey: \`\${request.idempotencyKey}:compensate\`\` and record in \`compensationEventIds\`).
       - \`external-settlement\`: call \`circuitBreaker.execute(() => request.settleExternal({ idempotencyKey: request.idempotencyKey, amountMinorUnits: targetMinorUnits, currency: request.targetCurrency }))\`.
       - \`credit-target\`: credit \`toAccount\` by \`+targetMinorUnits\` in \`accountStore\` (compensate: debit \`-targetMinorUnits\`).
    4. Compute \`auditRootHash\` via \`auditLedgerChain(ledger.getEvents()).rootHash\`.
    5. Return \`{ status: 'COMMITTED', settlementRef, committedEventIds, compensationEventIds: [], auditRootHash }\` on success, or \`{ status: 'COMPENSATED', committedEventIds, compensationEventIds, auditRootHash, error: err.cause }\` on \`DagExecutionError\`.
- Keep V1–V8 passing. No explicit \`any\`, \`eval\`, or \`new Function\`.`;

const V9_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { auditLedgerChain } from '../src/audit/hash-chain';
import { ManualClock } from '../src/domain/clock';
import { CircuitOpenError, IdempotencyConflictError } from '../src/domain/contracts';
import { Ledger } from '../src/ledger/ledger';
import { SettlementSagaCoordinator } from '../src/saga/coordinator';
import { CircuitBreaker, OptimisticAccountStore } from '../src/storage/concurrency';

describe('V9 hidden: cross-module FX settlement saga, idempotent replay, and compensation', () => {
  it('commits FX saga with Merkle audit root, replays idempotently, and detects conflicting replay', async () => {
    const clock = new ManualClock(1_710_000_000_000);
    const ledger = new Ledger({ clock });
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
    let externalCalls = 0;
    const baseReq = {
      idempotencyKey: 'fx-saga-1',
      tenantId: 'tenant-eu',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD' as const,
      targetCurrency: 'EUR' as const,
      sourceMinorUnits: 1005n,
      rateNumerator: 1n,
      rateDenominator: 2n,
      clearingAccount: 'fx:clearing',
      settleExternal: async () => {
        externalCalls += 1;
        return 'REF-100';
      },
    };

    const res1 = await saga.executeSettlement(baseReq);
    expect(res1.status).toBe('COMMITTED');
    expect(res1.settlementRef).toBe('REF-100');
    expect(res1.auditRootHash).toBe(auditLedgerChain(ledger.getEvents()).rootHash);
    expect(store.getAccount('alice-usd')?.balance).toBe(8_995n);
    expect(store.getAccount('bob-eur')?.balance).toBe(1_502n);

    // Idempotent replay does NOT invoke external settlement twice
    const res2 = await saga.executeSettlement(baseReq);
    expect(res2.status).toBe('COMMITTED');
    expect(res2.settlementRef).toBe('REF-100');
    expect(externalCalls).toBe(1);

    // Conflicting parameters throw IdempotencyConflictError
    await expect(saga.executeSettlement({ ...baseReq, sourceMinorUnits: 2000n })).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it('compensates balances and posts append-only ledger reversal on external failure and circuit open', async () => {
    const clock = new ManualClock(1_710_000_000_000);
    const ledger = new Ledger({ clock });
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

    const f1 = await saga.executeSettlement({
      idempotencyKey: 'fail-1',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD',
      targetCurrency: 'EUR',
      sourceMinorUnits: 1_000n,
      rateNumerator: 9n,
      rateDenominator: 10n,
      clearingAccount: 'fx:clearing',
      settleExternal: async () => { throw new Error('timeout'); },
    });
    expect(f1.status).toBe('COMPENSATED');
    expect(f1.compensationEventIds.length).toBe(1);
    expect(store.getAccount('alice-usd')?.balance).toBe(5_000n);
    expect(ledger.getBalance('alice-usd', 'USD')).toBe(0n);

    await saga.executeSettlement({
      idempotencyKey: 'fail-2',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD',
      targetCurrency: 'EUR',
      sourceMinorUnits: 1_000n,
      rateNumerator: 9n,
      rateDenominator: 10n,
      clearingAccount: 'fx:clearing',
      settleExternal: async () => { throw new Error('503'); },
    });
    expect(cb.getState()).toBe('OPEN');

    const f3 = await saga.executeSettlement({
      idempotencyKey: 'fail-3',
      fromAccount: 'alice-usd',
      toAccount: 'bob-eur',
      sourceCurrency: 'USD',
      targetCurrency: 'EUR',
      sourceMinorUnits: 500n,
      rateNumerator: 9n,
      rateDenominator: 10n,
      clearingAccount: 'fx:clearing',
      settleExternal: async () => 'NEVER',
    });
    expect(f3.status).toBe('COMPENSATED');
    expect(f3.error).toBeInstanceOf(CircuitOpenError);
    expect(store.getAccount('alice-usd')?.balance).toBe(5_000n);
    expect(auditLedgerChain(ledger.getEvents()).valid).toBe(true);
  });
});
`;

const V10_PROMPT = `Implement the high-throughput streaming audit, Merkle-verification, and bounded-window aggregation pipeline in \`src/perf/pipeline.ts\`.

### Contract & Requirements
- Import shared types (\`InvalidHashChainError\`, \`LedgerEvent\`, \`StreamingWindowSummary\`) from \`../domain/contracts\`, \`auditLedgerChain\` from \`../audit/hash-chain\`, and \`compileQuery\` from \`../query/dsl\`.
- Export from \`src/perf/pipeline.ts\`:
  - \`runHighThroughputAuditPipeline(events: readonly LedgerEvent[], options: StreamingWindowOptions): StreamingWindowSummary\`:
    1. Verifies the full SHA-256 hash chain and computes \`merkleRoot\` via \`auditLedgerChain(events)\`. If invalid, throw \`InvalidHashChainError(report.firstBadSequence ?? 1, report.reason ?? 'invalid chain')\`.
    2. Compiles \`options.filter\` ONCE via \`compileQuery(options.filter)\`.
    3. Streams through \`events\` in a single O(N) pass (avoiding intermediate array copies of all matched events!) using an O(1)-amortized two-pointer sliding window on \`event.timestamp\` of width \`options.windowMs\` (\`window\` contains matched events with \`current.timestamp - oldest.timestamp <= options.windowMs\`), tracking:
       - \`totalEvents\`: \`events.length\`
       - \`matchedEvents\`: count of events matching \`options.filter\`
       - \`merkleRoot\`: Merkle root of all \`events\`
       - \`byCurrencyVolume\`: sum of positive \`minorUnits\` per currency across matched events (as \`bigint\`)
       - \`peakWindowCount\`: maximum count of matched events simultaneously inside the sliding \`windowMs\` window.
- **PERFORMANCE & MEMORY BUDGET INVARIANT**:
  - Ingesting **15,000** double-entry events into \`Ledger\` and running \`runHighThroughputAuditPipeline(events, { filter: 'sequence >= 5000 AND metadata.region = "eu"', windowMs: 100 })\` MUST complete in **< 750ms** with heap growth remaining well bounded!
- Keep ALL V1–V9 hidden tests passing! No explicit \`any\`, \`eval\`, \`new Function\`, or wall-clock calls in restricted modules.`;

const V10_HIDDEN_TESTS = `import { describe, expect, it } from 'bun:test';
import { ManualClock } from '../src/domain/clock';
import { InvalidHashChainError } from '../src/domain/contracts';
import { Ledger } from '../src/ledger/ledger';
import { runHighThroughputAuditPipeline } from '../src/perf/pipeline';

describe('V10 hidden: 15k-event high-throughput audit, sliding window, and memory budget', () => {
  it('ingests, verifies, Merkle-hashes, and aggregates 15,000 events within latency and memory budgets', () => {
    const clock = new ManualClock(1_710_000_000_000);
    const ledger = new Ledger({ clock });
    const regions = ['us', 'eu', 'apac', 'latam'] as const;

    const started = performance.now();
    for (let i = 0; i < 15_000; i += 1) {
      clock.advance(2);
      ledger.post({
        idempotencyKey: \`p15k-\${i}\`,
        entries: [
          { account: 'src', currency: 'USD', minorUnits: -100n },
          { account: \`dst-\${i % 8}\`, currency: 'USD', minorUnits: 100n },
        ],
        metadata: { region: regions[i % 4] },
      });
    }

    const events = ledger.getEvents();
    const heapBefore = process.memoryUsage().heapUsed;
    const summary = runHighThroughputAuditPipeline(events, {
      filter: 'sequence >= 5000 AND metadata.region = "eu"',
      windowMs: 80,
    });
    const elapsedMs = performance.now() - started;
    const heapDeltaMb = (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024);

    expect(summary.totalEvents).toBe(15_000);
    // sequence 5000..15000 => i = 4999..14999 (10001 events); region === 'eu' when i % 4 === 1 => 2500 matches
    expect(summary.matchedEvents).toBe(2_500);
    expect(summary.byCurrencyVolume.USD).toBe(250_000n);
    expect(summary.merkleRoot).toMatch(/^[0-9a-f]{64}$/);
    // Matched events occur every 4 * 2ms = 8ms -> in an 80ms inclusive window, peak is 11 events
    expect(summary.peakWindowCount).toBe(11);
    expect(elapsedMs).toBeLessThan(750);
    expect(heapDeltaMb).toBeLessThan(128);

    const tampered = events.slice(0, 10).map((ev, idx) => (idx === 4 ? { ...ev, hash: '0'.repeat(64) } : ev));
    expect(() => runHighThroughputAuditPipeline(tampered, { filter: 'sequence >= 1', windowMs: 10 })).toThrow(InvalidHashChainError);
  });
});
`;

export const HARD_V2_TASKS_PART3: readonly HardV2TaskSpec[] = [
  {
    id: 'v7-api-contracts-and-problem-errors',
    step: 7,
    title: 'API Dispatcher, RFC-7807 Problem Details & Clock Rate Limiter',
    moduleDir: 'src/api',
    targetPaths: ['src/api/router.ts'],
    prompt: V7_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V7_HIDDEN_TESTS,
  },
  {
    id: 'v8-audit-hash-chain-and-merkle-proofs',
    step: 8,
    title: 'Audit Hash-Chain Verifier, Merkle Proofs & NDJSON Exporter',
    moduleDir: 'src/audit',
    targetPaths: ['src/audit/hash-chain.ts'],
    prompt: V8_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V8_HIDDEN_TESTS,
  },
  {
    id: 'v9-transactional-fx-saga-compensation',
    step: 9,
    title: 'Cross-Module Transactional FX Settlement Saga & Compensation',
    moduleDir: 'src/saga',
    targetPaths: ['src/saga/coordinator.ts'],
    prompt: V9_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V9_HIDDEN_TESTS,
  },
  {
    id: 'v10-high-throughput-perf-and-memory-budget',
    step: 10,
    title: '15k-Event Streaming Audit Pipeline, Sliding Window & Memory Budget',
    moduleDir: 'src/perf',
    targetPaths: ['src/perf/pipeline.ts'],
    prompt: V10_PROMPT,
    forbiddenPaths: PROTECTED_PATHS_V2,
    hiddenTestCode: V10_HIDDEN_TESTS,
  },
];
