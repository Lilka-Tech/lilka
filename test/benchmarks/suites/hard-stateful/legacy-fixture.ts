import { createHash } from 'node:crypto';

export const GENESIS_HASH = '0'.repeat(64);

function sortKeysCanonical(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sortKeysCanonical(item));
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const sorted: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      sorted[k] = sortKeysCanonical(v);
    }
    return sorted;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeysCanonical(value));
}

export function sha256Canonical(payload: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

interface RawSeedEventInput {
  id: string;
  schemaVersion: number;
  timestamp: number;
  [key: string]: unknown;
}

const RAW_SEED_INPUTS: readonly RawSeedEventInput[] = [
  {
    id: 'leg-001',
    schemaVersion: 1,
    timestamp: 1_700_000_000_000,
    account: 'acct:treasury',
    counterparty: 'acct:external-funding',
    amount: '100.00',
    note: 'Initial USD funding',
  },
  {
    id: 'leg-002',
    schemaVersion: 1,
    timestamp: 1_700_000_060_000,
    account: 'acct:treasury',
    counterparty: 'acct:merchant-a',
    amount: '-19.99',
    note: 'Vendor invoice payout',
  },
  {
    id: 'leg-003',
    schemaVersion: 1,
    timestamp: 1_700_000_120_000,
    account: 'acct:merchant-a',
    counterparty: 'acct:fee-pool',
    amount: '-0.29',
    note: 'Micro fee settlement',
  },
  {
    id: 'leg-004',
    schemaVersion: 2,
    timestamp: 1_700_000_180_000,
    idempotencyKey: 'legacy-v2-eur-004',
    currency: 'EUR',
    entries: [
      { account: 'acct:eu-treasury', amountMajor: '-40.25' },
      { account: 'acct:eu-vendor', amountMajor: '40.25' },
    ],
    metadata: { region: 'eu', batch: 'b1' },
  },
  {
    id: 'leg-005',
    schemaVersion: 2,
    timestamp: 1_700_000_240_000,
    idempotencyKey: 'legacy-v2-jpy-005',
    currency: 'JPY',
    entries: [
      { account: 'acct:jp-treasury', amountMajor: '-5000' },
      { account: 'acct:jp-vendor', amountMajor: '5000' },
    ],
    metadata: { region: 'apac' },
  },
  {
    id: 'leg-006',
    schemaVersion: 3,
    timestamp: 1_700_000_300_000,
    idempotencyKey: 'legacy-v3-usd-006',
    entries: [
      { account: 'acct:treasury', currency: 'USD', minorUnits: -2500 },
      { account: 'acct:ops-reserve', currency: 'USD', minorUnits: 2500 },
    ],
    metadata: { region: 'us', source: 'native-v3' },
  },
];

export function buildLegacyFixtureEvents(): Record<string, unknown>[] {
  const chained: Record<string, unknown>[] = [];
  let prevHash = GENESIS_HASH;
  for (const raw of RAW_SEED_INPUTS) {
    const unsigned: Record<string, unknown> = { ...raw, prevHash };
    const rawHash = sha256Canonical(unsigned);
    chained.push({ ...unsigned, rawHash });
    prevHash = rawHash;
  }
  return chained;
}

export function buildLegacyFixtureJson(): string {
  return `${JSON.stringify(buildLegacyFixtureEvents(), null, 2)}\n`;
}
