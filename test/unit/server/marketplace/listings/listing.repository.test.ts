import { describe, expect, it } from 'bun:test';
import { TypeormListingRepository } from '@server/marketplace/listings/outbound/adapters/typeorm-listing.repository';

describe('ListingRepository', () => {
  it('browses published listings with deterministic ordering before pagination', async () => {
    let receivedFindOptions: any;
    let receivedCountOptions: any;
    const repo = {
      find: async (options: any) => {
        receivedFindOptions = options;
        return [];
      },
      count: async (options: any) => {
        receivedCountOptions = options;
        return 0;
      },
    };
    const listingRepository = new TypeormListingRepository(repo as any);

    await listingRepository.browsePublished({ page: 2, limit: 10, type: 'agent' });

    expect(receivedFindOptions).toEqual({
      where: { status: 'published', type: 'agent' },
      order: {
        publishedAt: 'DESC',
        createdAt: 'DESC',
        id: 'ASC',
      },
      skip: 10,
      take: 10,
      relations: ['seller'],
    });
    expect(receivedCountOptions).toEqual({
      where: { status: 'published', type: 'agent' },
    });
  });
});
