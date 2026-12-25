export const BASE_V2_PACKAGE_JSON = `${JSON.stringify(
  {
    name: 'ledger-platform-v2-bench',
    version: '2.0.0',
    private: true,
    type: 'module',
    scripts: {
      test: 'bun test',
    },
  },
  null,
  2,
)}\n`;

export const BASE_V2_TSCONFIG_JSON = `${JSON.stringify(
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

export const BASE_V2_GITIGNORE = `node_modules/
dist/
.DS_Store
.hidden-eval-tests/
*.wal
`;

export const BASE_V2_CONTRACTS_TS = `/**
 * FROZEN SHARED DOMAIN CONTRACTS (v2 multi-module workspace).
 * DO NOT MODIFY THIS FILE.
 *
 * Canonical JSON Hashing Rules:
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

// --- V1: WAL Storage ---
export interface WalRecord<TPayload = unknown> {
  seq: number;
  crc: string;
  payload: TPayload;
}

export interface WalRecoveryReport<TPayload = unknown> {
  records: WalRecord<TPayload>[];
  truncatedTailLines: number;
  corruptedMidLines: number;
}

export class WalCorruptionError extends Error {
  readonly lineNumber: number;
  readonly reason: string;

  constructor(lineNumber: number, reason: string) {
    super(\`WAL corruption at line \${lineNumber}: \${reason}\`);
    this.name = 'WalCorruptionError';
    this.lineNumber = lineNumber;
    this.reason = reason;
  }
}

// --- V2: DAG Scheduler ---
export interface DagNode<TResult = unknown> {
  id: string;
  deps: readonly string[];
  priority?: number;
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

// --- V3: Double-Entry Ledger & FX ---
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
  tenantId?: string;
  idempotencyKey: string;
  timestamp?: number;
  entries: readonly LedgerEntryInput[];
  fxClearing?: FxClearingSpec;
  metadata?: Readonly<Record<string, unknown>>;
}

export interface LedgerEvent {
  id: string;
  schemaVersion: 4;
  tenantId: string;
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

// --- V4: Schema Evolution & Upcasting ---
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
  tenantId?: string;
  timestamp: number;
  idempotencyKey?: string;
  entries?: readonly LedgerEntryInput[];
  metadata: Readonly<Record<string, unknown>>;
  prevHash: string;
  rawHash: string;
  [key: string]: unknown;
}

// --- V5: Optimistic Concurrency & Circuit Breaker ---
export interface AccountRecord {
  accountId: string;
  currency: Currency;
  balance: bigint;
  version: number;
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

// --- V6: Query DSL & Keyset Pagination ---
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

// --- V7: API Contracts & RFC-7807 Problem Details ---
export interface ApiRequest {
  method: 'GET' | 'POST';
  path: string;
  headers?: Readonly<Record<string, string>>;
  query?: Readonly<Record<string, string>>;
  body?: unknown;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

// --- V8: Audit Hash Chain & Merkle Proofs ---
export interface MerkleProofStep {
  siblingHash: string;
  position: 'left' | 'right';
}

export interface MerkleInclusionProof {
  leafHash: string;
  leafIndex: number;
  rootHash: string;
  steps: MerkleProofStep[];
}

export interface AuditChainReport {
  valid: boolean;
  verifiedCount: number;
  rootHash: string;
  firstBadSequence: number | null;
  reason: string | null;
}

// --- V9: Transactional FX Saga ---
export interface SagaExternalDetails {
  idempotencyKey: string;
  amountMinorUnits: bigint;
  currency: Currency;
}

export interface SagaSettlementRequest {
  idempotencyKey: string;
  tenantId?: string;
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
  auditRootHash?: string;
  error?: unknown;
}

// --- V10: High-Throughput Performance & Memory Pipeline ---
export interface StreamingWindowSummary {
  totalEvents: number;
  matchedEvents: number;
  merkleRoot: string;
  byCurrencyVolume: Record<string, bigint>;
  peakWindowCount: number;
}
`;

export const BASE_V2_CLOCK_TS = `import type { Clock } from './contracts';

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

export const BASE_V2_MONEY_TS = `import { CURRENCY_DECIMALS, type Currency } from './contracts';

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

export function isSupportedCurrency(value: string): value is Currency {
  return Object.hasOwn(CURRENCY_DECIMALS, value);
}
`;
