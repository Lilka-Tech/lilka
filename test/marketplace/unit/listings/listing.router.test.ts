import { describe, expect, it } from 'bun:test';
import { ListingRouter } from '../../../../src/server/marketplace/listings/inbound/routers/listing.router';
import type { MarketplaceContextData } from '../../../../src/server/marketplace/users/inbound/middlewares/marketplace-trpc.context';

const mockFormatter = {
  toSummaryDto: (l: any) => l,
  toDetailDto: (l: any) => l,
  toSummaryDtoList: (ls: any[]) => ls,
} as any;

const mockCtx: MarketplaceContextData = {
  sellerId: 'seller-1',
  auth0Id: 'auth0|seller-1',
  displayName: 'Seller',
  email: 'seller@test.com',
  avatarUrl: null,
};

const mockListing = {
  id: 'listing-1',
  sellerId: 'seller-1',
  type: 'agent',
  title: 'Test',
  description: 'desc',
  tags: [],
  price: 0,
  currency: 'usd',
  status: 'published',
  downloadCount: 0,
  createdAt: new Date(),
  publishedAt: new Date(),
  packageJson: {},
  seller: { displayName: 'Seller', avatarUrl: null },
};

function makeService(overrides: Record<string, any> = {}) {
  return {
    browseListings: async () => ({ listings: [mockListing], total: 1, page: 1 }),
    getListingById: async () => mockListing,
    getMyListings: async () => [mockListing],
    createListing: async () => mockListing,
    updateListing: async () => mockListing,
    publishListing: async () => mockListing,
    unlistListing: async () => mockListing,
    deleteListing: async () => undefined,
    downloadPackage: async () => ({}),
    ...overrides,
  } as any;
}

describe('ListingRouter', () => {
  it('delegates browseListings to service', async () => {
    const router = new ListingRouter(makeService(), mockFormatter);
    const result = await router.browseListings({ page: 1, limit: 20 });
    expect(result.total).toBe(1);
  });

  it('delegates getListingById to service', async () => {
    const router = new ListingRouter(makeService(), mockFormatter);
    const result = await router.getListingById('listing-1');
    expect(result.id).toBe('listing-1');
  });

  it('delegates createListing to service with sellerId from context', async () => {
    const created = { ...mockListing, status: 'draft' };
    const router = new ListingRouter(makeService({ createListing: async () => created }), mockFormatter);
    const result = await router.createListing(mockCtx, {
      type: 'agent',
      title: 'New',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: {},
    });
    expect(result.status).toBe('draft');
  });

  it('delegates publishListing to service', async () => {
    const router = new ListingRouter(makeService(), mockFormatter);
    const result = await router.publishListing(mockCtx, 'listing-1');
    expect(result.status).toBe('published');
  });

  it('delegates deleteListing to service', async () => {
    const router = new ListingRouter(makeService(), mockFormatter);
    await router.deleteListing(mockCtx, 'listing-1');
  });

  it('delegates downloadPackage to service', async () => {
    const router = new ListingRouter(makeService({ downloadPackage: async () => ({ version: '1.0' }) }), mockFormatter);
    const result = await router.downloadPackage('listing-1');
    expect(result).toEqual({ version: '1.0' });
  });
});
