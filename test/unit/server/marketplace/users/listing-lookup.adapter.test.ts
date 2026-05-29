import { describe, expect, it } from 'bun:test';
import { ListingLookupAdapter } from '@server/marketplace/users/outbound/adapters/listing-lookup.adapter';

describe('ListingLookupAdapter', () => {
  it('delegates published listing count to the listings use case', async () => {
    let receivedSellerId: string | undefined;
    const countPublishedListingsBySellerUseCase = {
      execute: async (sellerId: string) => {
        receivedSellerId = sellerId;
        return 3;
      },
    };
    const adapter = new ListingLookupAdapter(countPublishedListingsBySellerUseCase as any);

    const result = await adapter.countPublishedBySeller('seller-1');

    expect(receivedSellerId).toBe('seller-1');
    expect(result).toBe(3);
  });
});
