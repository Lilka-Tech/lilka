import { describe, expect, it } from 'bun:test';
import { ListingLookupAdapter } from '@server/api/users/outbound/adapters/listing-lookup.adapter';

describe('ListingLookupAdapter', () => {
  it('does not count marketplace listings from the platform API', async () => {
    const adapter = new ListingLookupAdapter();
    await expect(adapter.countPublishedBySeller('seller-1')).resolves.toBe(0);
  });
});
