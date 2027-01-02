export const BASE_PACKAGE_JSON = `${JSON.stringify(
  {
    name: 'ledger-engine-bench',
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: {
      test: 'bun test',
    },
  },
  null,
  2,
)}\n`;

export const BASE_TSCONFIG_JSON = `${JSON.stringify(
  {
    compilerOptions: {
      target: 'ES2023',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      noImplicitAny: true,
      strictNullChecks: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: true,
      noEmit: true,
    },
    include: ['src/**/*.ts', 'test/**/*.ts'],
  },
  null,
  2,
)}\n`;

export const BASE_GITIGNORE = `node_modules/
dist/
.DS_Store
.hidden-eval-tests/
`;

export const BASE_CONTRACTS_TS = `/**
 * FROZEN SHARED DOMAIN CONTRACTS.
 * DO NOT MODIFY THIS FILE.
 *
 * Canonical JSON Hashing Rules (used across ledger & legacy event chains):
 * - Recursively sort all object keys by UTF-16 code unit order (a < b ? -1 : a > b ? 1 : 0).
 * - Omit object properties whose value is \`undefined\`.
 * - Preserve array order and recursively canonicalize array elements.
 * - Serialize \`bigint\` values as their base-10 string representation (\`value.toString()\`).
 * - Compute SHA-256 hex digest over \`canonicalJson(envelopeWithoutHash)\`.
 */

export const GENESIS_HASH = '0'.repeat(64);

export type Currency = 'USD' | 'EUR' | 'GBP' | 'JPY' | 'BRL';

export const CURRENCY_DECIMALS: Readonly<Record<Currency, number>> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  JPY: 0,
  BRL: 2,
};

export interface Clock {
  now(): number;
}

export interface DagNode<TResult = unknown> {
  id: string;
  deps: readonly string[];
  run: () => Promise<TResult> | TResult;
  compensate?: (result: TResult) => Promise<void> | void;
}

export interface DagExecutionOptions {
  maxConcurrency?: number;
}

export interface DagCompensationError {
  nodeId: string;
  error: unknown;
}

export interface DagExecutionResult {
  order: string[];
  results: ReadonlyMap<string, unknown>;
}

export class CycleDetectedError extends Error {
  readonly cycle: readonly string[];

  constructor(cycle: readonly string[]) {
    super(\`Cycle detected in DAG: \${cycle.join(' -> ')}\`);
    this.name = 'CycleDetectedError';
    this.cycle = [...cycle];
  }
}

export class DagExecutionError extends Error {
  readonly failedNodeId: string;
  readonly cause: unknown;
  readonly compensatedOrder: readonly string[];
  readonly compensationErrors: readonly DagCompensationError[];

  constructor(
    failedNodeId: string,
    cause: unknown,
    compensatedOrder: readonly string[],
    compensationErrors: readonly DagCompensationError[],
  ) {
    const causeMsg = cause instanceof Error ? cause.message : String(cause);
    super(\`DAG execution failed at node "\${failedNodeId}": \${causeMsg}\`);
    this.name = 'DagExecutionError';
    this.failedNodeId = failedNodeId;
    this.cause = cause;
    this.compensatedOrder = [...compensatedOrder];
    this.compensationErrors = [...compensationErrors];
  }
}

export interface LedgerEntryInput {
  account: string;
  currency: Currency;
  minorUnits: bigint;
}

export interface FxClearingSpec {
  fromCurrency: Currency;
  toCurrency: Currency;
  rateNumerator: bigint;
  rateDenominator: bigint;
}

export interface PostTransactionInput {
  id?: string;
  idempotencyKey: string;
  timestamp?: number;
  entries: readonly LedgerEntryInput[];
  fxClearing?: FxClearingSpec;
  metadata?: Readonly<Record<string, unknown>>;
}

export interface LedgerEvent {
  id: string;
  schemaVersion: 3;
  sequence: number;
  timestamp: number;
  idempotencyKey: string;
  entries: readonly LedgerEntryInput[];
  fxClearing?: FxClearingSpec;
  metadata: Readonly<Record<string, unknown>>;
  prevHash: string;
  hash: string;
}

export interface LedgerSnapshot {
  lastSequence: number;
  lastHash: string;
  balances: Readonly<Record<string, Readonly<Record<string, bigint>>>>;
}

export class UnbalancedTransactionError extends Error {
  readonly currency: Currency;
  readonly delta: bigint;

  constructor(currency: Currency, delta: bigint) {
    super(\`Unbalanced transaction for \${currency}: delta=\${delta.toString()}\`);
    this.name = 'UnbalancedTransactionError';
    this.currency = currency;
    this.delta = delta;
  }
}

export class IdempotencyConflictError extends Error {
  readonly idempotencyKey: string;

  constructor(idempotencyKey: string) {
    super(\`Idempotency conflict for key "\${idempotencyKey}"\`);
    this.name = 'IdempotencyConflictError';
    this.idempotencyKey = idempotencyKey;
  }
}

export class InvalidHashChainError extends Error {
  readonly sequence: number;
  readonly reason: string;

  constructor(sequence: number, reason: string) {
    super(\`Invalid hash chain at sequence \${sequence}: \${reason}\`);
    this.name = 'InvalidHashChainError';
    this.sequence = sequence;
    this.reason = reason;
  }
}

export interface RawLegacyEvent {
  id: string;
  schemaVersion: number;
  timestamp: number;
  prevHash: string;
  rawHash: string;
  [key: string]: unknown;
}

export interface UpcastedEvent {
  id: string;
  schemaVersion: number;
  timestamp: number;
  idempotencyKey?: string;
  entries?: readonly LedgerEntryInput[];
  metadata: Readonly<Record<string, unknown>>;
  prevHash: string;
  rawHash: string;
  [key: string]: unknown;
}

export class VersionConflictError extends Error {
  readonly accountId: string;
  readonly expected: number;
  readonly actual: number;

  constructor(accountId: string, expected: number, actual: number) {
    super(\`Version conflict for account "\${accountId}": expected \${expected}, got \${actual}\`);
    this.name = 'VersionConflictError';
    this.accountId = accountId;
    this.expected = expected;
    this.actual = actual;
  }
}

export class CircuitOpenError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super(\`Circuit breaker is OPEN; retry after \${retryAfterMs}ms\`);
    this.name = 'CircuitOpenError';
    this.retryAfterMs = retryAfterMs;
  }
}

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export class QuerySyntaxError extends Error {
  readonly line: number;
  readonly column: number;

  constructor(message: string, line: number, column: number) {
    super(\`Query syntax error at \${line}:\${column}: \${message}\`);
    this.name = 'QuerySyntaxError';
    this.line = line;
    this.column = column;
  }
}

export interface PageOptions {
  filter?: string;
  sortBy: string;
  order?: 'asc' | 'desc';
  limit: number;
  cursor?: string;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface SagaExternalDetails {
  idempotencyKey: string;
  amountMinorUnits: bigint;
  currency: Currency;
}

export interface SagaSettlementRequest {
  idempotencyKey: string;
  fromAccount: string;
  toAccount: string;
  sourceCurrency: Currency;
  targetCurrency: Currency;
  sourceMinorUnits: bigint;
  rateNumerator: bigint;
  rateDenominator: bigint;
  clearingAccount: string;
  settleExternal: (details: SagaExternalDetails) => Promise<string>;
  metadata?: Readonly<Record<string, unknown>>;
}

export interface SagaSettlementResult {
  status: 'COMMITTED' | 'COMPENSATED';
  settlementRef?: string;
  committedEventIds: string[];
  compensationEventIds: string[];
  error?: unknown;
}
`;

export const BASE_CLOCK_TS = `import type { Clock } from './contracts';

export class ManualClock implements Clock {
  private currentMs: number;

  constructor(initialMs = 0) {
    this.currentMs = initialMs;
  }

  now(): number {
    return this.currentMs;
  }

  advance(deltaMs: number): number {
    if (deltaMs < 0) {
      throw new Error('Cannot advance clock by negative duration');
    }
    this.currentMs += deltaMs;
    return this.currentMs;
  }

  set(epochMs: number): void {
    this.currentMs = epochMs;
  }
}

export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
}
`;

export const BASE_LEDGER_TS = `import { CURRENCY_DECIMALS, type Currency } from './contracts';

export function formatMinorUnits(minorUnits: bigint, currency: Currency): string {
  const decimals = CURRENCY_DECIMALS[currency];
  const sign = minorUnits < 0n ? '-' : '';
  const abs = minorUnits < 0n ? -minorUnits : minorUnits;
  if (decimals === 0) {
    return \`\${sign}\${abs.toString()} \${currency}\`;
  }
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(decimals, '0');
  return \`\${sign}\${whole.toString()}.\${frac} \${currency}\`;
}

export class Ledger {
  post(): never {
    throw new Error('Ledger v2 not implemented yet');
  }
}
`;

export const BASE_DAG_TS = `import type { DagExecutionOptions, DagExecutionResult, DagNode } from './contracts';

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

export const BASE_BASELINE_TEST_TS = `import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ManualClock } from '../src/clock';
import { GENESIS_HASH } from '../src/contracts';
import { validateNodeIds } from '../src/dag';
import { formatMinorUnits } from '../src/ledger';

describe('base repository sanity checks', () => {
  it('advances ManualClock deterministically', () => {
    const clock = new ManualClock(1_000);
    expect(clock.now()).toBe(1_000);
    expect(clock.advance(250)).toBe(1_250);
    clock.set(5_000);
    expect(clock.now()).toBe(5_000);
  });

  it('formats minor units respecting currency decimals', () => {
    expect(formatMinorUnits(1250n, 'USD')).toBe('12.50 USD');
    expect(formatMinorUnits(-5n, 'EUR')).toBe('-0.05 EUR');
    expect(formatMinorUnits(5000n, 'JPY')).toBe('5000 JPY');
  });

  it('rejects duplicate DAG node IDs', () => {
    expect(() =>
      validateNodeIds([
        { id: 'a', deps: [], run: () => 1 },
        { id: 'a', deps: [], run: () => 2 },
      ]),
    ).toThrow('Duplicate node ID');
  });

  it('ships valid legacy-events fixture starting at GENESIS_HASH', () => {
    const raw = JSON.parse(readFileSync(path.resolve('fixtures/legacy-events.json'), 'utf8')) as Array<{ prevHash: string }>;
    expect(raw.length).toBe(6);
    expect(raw[0]?.prevHash).toBe(GENESIS_HASH);
  });
});
`;
