export const BASE_V2_WAL_STORE_TS = `import type { WalRecord, WalRecoveryReport } from '../domain/contracts';

export class WalStore<TPayload = unknown> {
  readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  append(_payload: TPayload): WalRecord<TPayload> {
    throw new Error('WalStore.append not implemented yet');
  }

  recover(): WalRecoveryReport<TPayload> {
    throw new Error('WalStore.recover not implemented yet');
  }

  compact(_retainFromSeq: number): number {
    throw new Error('WalStore.compact not implemented yet');
  }
}
`;

export const BASE_V2_DAG_TS = `import type { DagExecutionOptions, DagExecutionResult, DagNode } from '../domain/contracts';

export function validateNodeIds(nodes: readonly DagNode[]): void {
  const seen = new Set<string>();
  for (const node of nodes) {
    if (!node.id || node.id.trim().length === 0) {
      throw new Error('Node ID must be non-empty');
    }
    if (seen.has(node.id)) {
      throw new Error(\`Duplicate node ID: \${node.id}\`);
    }
    seen.add(node.id);
  }
}

export async function executeDag(_nodes: readonly DagNode[], _options?: DagExecutionOptions): Promise<DagExecutionResult> {
  throw new Error('executeDag not implemented yet');
}
`;

export const BASE_V2_LEDGER_TS = `import type { Clock, Currency, LedgerEvent, LedgerSnapshot, PostTransactionInput } from '../domain/contracts';

export function canonicalJson(_value: unknown): string {
  throw new Error('canonicalJson not implemented yet');
}

export function bankersRoundDivide(_numerator: bigint, _denominator: bigint): bigint {
  throw new Error('bankersRoundDivide not implemented yet');
}

export function convertCurrency(_amountMinorUnits: bigint, _rateNumerator: bigint, _rateDenominator: bigint): bigint {
  throw new Error('convertCurrency not implemented yet');
}

export class Ledger {
  constructor(_options?: { clock?: Clock; walPath?: string }) {}

  post(_input: PostTransactionInput): LedgerEvent {
    throw new Error('Ledger.post not implemented yet');
  }

  getBalance(_account: string, _currency: Currency): bigint {
    return 0n;
  }

  getEvents(): readonly LedgerEvent[] {
    return [];
  }

  verifyChain(_events?: readonly LedgerEvent[]): void {
    throw new Error('Ledger.verifyChain not implemented yet');
  }

  createSnapshot(): LedgerSnapshot {
    throw new Error('Ledger.createSnapshot not implemented yet');
  }

  static replayFromSnapshot(_snapshot: LedgerSnapshot, _tailEvents: readonly LedgerEvent[], _clock?: Clock): Ledger {
    throw new Error('Ledger.replayFromSnapshot not implemented yet');
  }

  static recoverFromWal(_walPath: string, _clock?: Clock): Ledger {
    throw new Error('Ledger.recoverFromWal not implemented yet');
  }
}
`;

export const BASE_V2_MIGRATIONS_TS = `import type { Currency, RawLegacyEvent, UpcastedEvent } from '../domain/contracts';

export type UpcasterFn = (event: RawLegacyEvent) => RawLegacyEvent;

export function parseMajorToMinorUnits(_amountMajor: string, _currency: Currency): bigint {
  throw new Error('parseMajorToMinorUnits not implemented yet');
}

export class UpcasterPipeline {
  register(_fromVersion: number, _toVersion: number, _upcaster: UpcasterFn): this {
    return this;
  }

  upcast(_rawEvent: RawLegacyEvent): UpcastedEvent {
    throw new Error('UpcasterPipeline.upcast not implemented yet');
  }

  upcastChain(_rawEvents: readonly RawLegacyEvent[]): UpcastedEvent[] {
    throw new Error('UpcasterPipeline.upcastChain not implemented yet');
  }
}

export function createDefaultLedgerUpcasterPipeline(): UpcasterPipeline {
  throw new Error('createDefaultLedgerUpcasterPipeline not implemented yet');
}

export function loadAndUpcastLegacyEvents(_filePath: string): UpcastedEvent[] {
  throw new Error('loadAndUpcastLegacyEvents not implemented yet');
}
`;

export const BASE_V2_CONCURRENCY_TS = `import type { AccountRecord, CircuitState, Clock, Currency } from '../domain/contracts';

export interface CircuitBreakerOptions {
  clock: Clock;
  failureRateThreshold: number;
  minSamples: number;
  windowMs: number;
  cooldownMs: number;
  halfOpenMaxProbes: number;
}

export interface TransferLeg {
  accountId: string;
  deltaMinorUnits: bigint;
}

export class OptimisticAccountStore {
  createAccount(_accountId: string, _currency: Currency, _initialMinorUnits: bigint): AccountRecord {
    throw new Error('OptimisticAccountStore.createAccount not implemented yet');
  }

  getAccount(_accountId: string): AccountRecord | undefined {
    return undefined;
  }

  updateBalance(_accountId: string, _expectedVersion: number, _deltaMinorUnits: bigint): AccountRecord {
    throw new Error('OptimisticAccountStore.updateBalance not implemented yet');
  }

  transferAtomic(
    _fromAccountId: string,
    _toAccountId: string,
    _amountMinorUnits: bigint,
    _delayHook?: () => Promise<void>,
  ): Promise<{ fromVersion: number; toVersion: number }> {
    return Promise.reject(new Error('OptimisticAccountStore.transferAtomic not implemented yet'));
  }

  transferMultiLeg(_legs: readonly TransferLeg[], _delayHook?: () => Promise<void>): Promise<Readonly<Record<string, number>>> {
    return Promise.reject(new Error('OptimisticAccountStore.transferMultiLeg not implemented yet'));
  }
}

export class CircuitBreaker {
  constructor(_options: CircuitBreakerOptions) {}

  getState(): CircuitState {
    return 'CLOSED';
  }

  execute<T>(_fn: () => Promise<T> | T): Promise<T> {
    return Promise.reject(new Error('CircuitBreaker.execute not implemented yet'));
  }
}
`;

export const BASE_V2_QUERY_TS = `import type { PageOptions, PageResult } from '../domain/contracts';

export type QueryAstNode = { kind: string; [key: string]: unknown };

export function parseQuery(_input: string): QueryAstNode {
  throw new Error('parseQuery not implemented yet');
}

export function evaluateQuery(_ast: QueryAstNode, _record: Readonly<Record<string, unknown>>): boolean {
  throw new Error('evaluateQuery not implemented yet');
}

export function compileQuery(_input: string): (record: Readonly<Record<string, unknown>>) => boolean {
  throw new Error('compileQuery not implemented yet');
}

export function paginate<T extends Readonly<Record<string, unknown>> & { id: string }>(
  _records: readonly T[],
  _options: PageOptions,
): PageResult<T> {
  throw new Error('paginate not implemented yet');
}
`;

export const BASE_V2_API_ROUTER_TS = `import type { ApiRequest, ApiResponse, Clock } from '../domain/contracts';
import type { Ledger } from '../ledger/ledger';
import type { OptimisticAccountStore } from '../storage/concurrency';

export interface RateLimitConfig {
  capacity: number;
  refillPerSec: number;
}

export interface ApiRouterDeps {
  ledger: Ledger;
  accountStore: OptimisticAccountStore;
  clock: Clock;
  rateLimit?: RateLimitConfig;
}

export class LedgerApiRouter {
  constructor(_deps: ApiRouterDeps) {}

  handle(_request: ApiRequest): Promise<ApiResponse> {
    return Promise.reject(new Error('LedgerApiRouter.handle not implemented yet'));
  }
}
`;

export const BASE_V2_AUDIT_TS = `import type { AuditChainReport, LedgerEvent, MerkleInclusionProof } from '../domain/contracts';

export function computeMerkleRoot(_leafHashes: readonly string[]): string {
  throw new Error('computeMerkleRoot not implemented yet');
}

export function buildInclusionProof(_leafHashes: readonly string[], _leafIndex: number): MerkleInclusionProof {
  throw new Error('buildInclusionProof not implemented yet');
}

export function verifyInclusionProof(_proof: MerkleInclusionProof): boolean {
  throw new Error('verifyInclusionProof not implemented yet');
}

export function auditLedgerChain(_events: readonly LedgerEvent[]): AuditChainReport {
  throw new Error('auditLedgerChain not implemented yet');
}

export function exportAuditNdjson(_events: readonly LedgerEvent[], _filter?: string): string {
  throw new Error('exportAuditNdjson not implemented yet');
}
`;

export const BASE_V2_SAGA_TS = `import type { Clock, SagaSettlementRequest, SagaSettlementResult } from '../domain/contracts';
import type { Ledger } from '../ledger/ledger';
import type { CircuitBreaker, OptimisticAccountStore } from '../storage/concurrency';

export interface SagaCoordinatorDeps {
  ledger: Ledger;
  accountStore: OptimisticAccountStore;
  circuitBreaker: CircuitBreaker;
  clock: Clock;
}

export class SettlementSagaCoordinator {
  constructor(_deps: SagaCoordinatorDeps) {}

  executeSettlement(_request: SagaSettlementRequest): Promise<SagaSettlementResult> {
    return Promise.reject(new Error('SettlementSagaCoordinator.executeSettlement not implemented yet'));
  }
}
`;

export const BASE_V2_PERF_TS = `import type { LedgerEvent, StreamingWindowSummary } from '../domain/contracts';

export interface StreamingWindowOptions {
  filter: string;
  windowMs: number;
}

export function runHighThroughputAuditPipeline(_events: readonly LedgerEvent[], _options: StreamingWindowOptions): StreamingWindowSummary {
  throw new Error('runHighThroughputAuditPipeline not implemented yet');
}
`;

export const BASE_V2_BASELINE_TEST_TS = `import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ManualClock } from '../src/domain/clock';
import { GENESIS_HASH } from '../src/domain/contracts';
import { formatMinorUnits, isSupportedCurrency } from '../src/domain/money';
import { validateNodeIds } from '../src/scheduler/dag';

describe('hard-stateful-v2 base repository sanity checks', () => {
  it('advances ManualClock deterministically', () => {
    const clock = new ManualClock(1_000);
    expect(clock.now()).toBe(1_000);
    expect(clock.advance(250)).toBe(1_250);
    clock.set(5_000);
    expect(clock.now()).toBe(5_000);
  });

  it('formats minor units and validates currencies', () => {
    expect(formatMinorUnits(1250n, 'USD')).toBe('12.50 USD');
    expect(formatMinorUnits(-5n, 'BRL')).toBe('-0.05 BRL');
    expect(formatMinorUnits(5000n, 'JPY')).toBe('5000 JPY');
    expect(isSupportedCurrency('EUR')).toBe(true);
    expect(isSupportedCurrency('BTC')).toBe(false);
  });

  it('rejects duplicate DAG node IDs', () => {
    expect(() =>
      validateNodeIds([
        { id: 'a', deps: [], run: () => 1 },
        { id: 'a', deps: [], run: () => 2 },
      ]),
    ).toThrow('Duplicate node ID');
  });

  it('ships valid v2 legacy-events fixture starting at GENESIS_HASH', () => {
    const raw = JSON.parse(readFileSync(path.resolve('fixtures/legacy-events.json'), 'utf8')) as Array<{ prevHash: string; schemaVersion: number }>;
    expect(raw.length).toBe(6);
    expect(raw[0]?.prevHash).toBe(GENESIS_HASH);
    expect(raw[5]?.schemaVersion).toBe(4);
  });
});
`;
