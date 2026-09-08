import { describe, expect, it } from 'bun:test';
import {
  digestMarketplaceCatalog,
  LilkaMarketplaceMetadataVerifier,
} from '@/server/lilka/skills/outbound/adapters/catalog/lilka-marketplace-metadata.verifier';

describe('Lilka marketplace metadata verifier', () => {
  it.each([
    undefined,
    '',
    'not-a-date',
    '2026-99-99T00:00:00Z',
    999999,
    {},
    '2000-01-01T00:00:00Z',
  ])('rejects missing, invalid or expired metadata dates: %p', (value) => {
    const verifier = new LilkaMarketplaceMetadataVerifier();
    expect(() => (verifier as any).notExpired(value, 'snapshot')).toThrow(/expired|invalid/);
  });

  it('accepts a valid future expiration', () => {
    const verifier = new LilkaMarketplaceMetadataVerifier();
    expect(() => (verifier as any).notExpired(new Date(Date.now() + 60_000).toISOString(), 'timestamp')).not.toThrow();
  });

  it('digests canonical JSON independently of transport whitespace', () => {
    const compact = '{"schemaVersion":1,"entries":[]}';
    const formatted = '{\n  "schemaVersion": 1,\n  "entries": []\n}\n';

    expect(digestMarketplaceCatalog(formatted)).toBe(digestMarketplaceCatalog(compact));
  });
});
