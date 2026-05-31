import { describe, expect, it, mock } from 'bun:test';
import { ListingLookupAdapter } from '@server/api/users/outbound/adapters/listing-lookup.adapter';

describe('ListingLookupAdapter', () => {
  it('sums published agencies and skills for a seller', async () => {
    const agencies = { execute: mock(async () => 2) } as any;
    const skills = { execute: mock(async () => 3) } as any;
    const adapter = new ListingLookupAdapter(agencies, skills);

    const result = await adapter.countPublishedBySeller('seller-1');

    expect(result).toBe(5);
    expect(agencies.execute).toHaveBeenCalledWith('seller-1');
    expect(skills.execute).toHaveBeenCalledWith('seller-1');
  });

  it('returns zero when no published entries exist', async () => {
    const agencies = { execute: async () => 0 } as any;
    const skills = { execute: async () => 0 } as any;
    const adapter = new ListingLookupAdapter(agencies, skills);

    const result = await adapter.countPublishedBySeller('seller-1');

    expect(result).toBe(0);
  });
});
