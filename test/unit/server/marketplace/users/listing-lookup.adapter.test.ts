import { describe, expect, it } from 'bun:test';
import { ListingLookupAdapter } from '@server/api/users/outbound/adapters/listing-lookup.adapter';

describe('ListingLookupAdapter', () => {
  it('sums published agencies and skills for a seller', async () => {
    const agencyRepo = { count: async () => 2 } as any;
    const skillRepo = { count: async () => 3 } as any;
    const adapter = new ListingLookupAdapter(agencyRepo, skillRepo);

    const result = await adapter.countPublishedBySeller('seller-1');

    expect(result).toBe(5);
  });

  it('returns zero when no published entries exist', async () => {
    const agencyRepo = { count: async () => 0 } as any;
    const skillRepo = { count: async () => 0 } as any;
    const adapter = new ListingLookupAdapter(agencyRepo, skillRepo);

    const result = await adapter.countPublishedBySeller('seller-1');

    expect(result).toBe(0);
  });
});
