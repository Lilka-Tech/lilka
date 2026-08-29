import { describe, expect, it } from 'bun:test';
import { digestMarketplaceCatalog } from '@/server/lilka/skills/outbound/adapters/catalog/lilka-marketplace-metadata.verifier';

describe('Lilka marketplace metadata verifier', () => {
  it('digests canonical JSON independently of transport whitespace', () => {
    const compact = '{"schemaVersion":1,"entries":[]}';
    const formatted = '{\n  "schemaVersion": 1,\n  "entries": []\n}\n';

    expect(digestMarketplaceCatalog(formatted)).toBe(digestMarketplaceCatalog(compact));
  });
});
