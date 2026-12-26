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

const RAW_V2_SEED_INPUTS: readonly RawSeedEventInput[] = [
  {
    id: 'v2-leg-001',
    schemaVersion: 1,
    timestamp: 1_710_000_000_000,
    account: 'acct:treasury',
    counterparty: 'acct:external-funding',
    amount: '250.00',
    note: 'Genesis funding',
  },
  {
    id: 'v2-leg-002',
    schemaVersion: 1,
    timestamp: 1_710_000_060_000,
    account: 'acct:treasury',
    counterparty: 'acct:merchant-alpha',
    amount: '-42.19',
    note: 'Settlement payout',
  },
  {
    id: 'v2-leg-003',
    schemaVersion: 2,
    timestamp: 1_710_000_120_000,
    idempotencyKey: 'legacy-v2-eur-003',
    currency: 'EUR',
    entries: [
      { account: 'acct:eu-treasury', amountMajor: '-80.50' },
      { account: 'acct:eu-vendor', amountMajor: '80.50' },
    ],
    metadata: { region: 'eu', batch: 'b1' },
  },
  {
    id: 'v2-leg-004',
    schemaVersion: 2,
    timestamp: 1_710_000_180_000,
    idempotencyKey: 'legacy-v2-jpy-004',
    currency: 'JPY',
    entries: [
      { account: 'acct:jp-treasury', amountMajor: '-7500' },
      { account: 'acct:jp-vendor', amountMajor: '7500' },
    ],
    metadata: { region: 'apac' },
  },
  {
    id: 'v2-leg-005',
    schemaVersion: 3,
    timestamp: 1_710_000_240_000,
    idempotencyKey: 'legacy-v3-usd-005',
    entries: [
      { account: 'acct:treasury', currency: 'USD', minorUnits: -1500 },
      { account: 'acct:ops-reserve', currency: 'USD', minorUnits: 1500 },
    ],
    metadata: { region: 'us', source: 'v3-legacy' },
  },
  {
    id: 'v2-leg-006',
    schemaVersion: 4,
    timestamp: 1_710_000_300_000,
    idempotencyKey: 'native-v4-brl-006',
    tenantId: 'tenant-br',
    entries: [
      { account: 'acct:br-treasury', currency: 'BRL', minorUnits: '-3300' },
      { account: 'acct:br-merchant', currency: 'BRL', minorUnits: '3300' },
    ],
    metadata: { region: 'latam', source: 'native-v4' },
  },
];

export function buildLegacyFixtureV2Events(): Record<string, unknown>[] {
  const chained: Record<string, unknown>[] = [];
  let prevHash = GENESIS_HASH;
  for (const raw of RAW_V2_SEED_INPUTS) {
    const unsigned: Record<string, unknown> = { ...raw, prevHash };
    const rawHash = sha256Canonical(unsigned);
    chained.push({ ...unsigned, rawHash });
    prevHash = rawHash;
  }
  return chained;
}

export function buildLegacyFixtureV2Json(): string {
  return `${JSON.stringify(buildLegacyFixtureV2Events(), null, 2)}\n`;
}
