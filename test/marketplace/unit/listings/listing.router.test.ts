import { describe, expect, it } from 'bun:test';
import { ListingRouter } from '../../../../src/server/marketplace/listings/inbound/routers/listing.router';
import type { MarketplaceContext } from '../../../../src/server/marketplace/listings/domain/types/marketplace-context.type';

const mockFormatter = {
  toOutput: (l: any) => l,
  toOutputList: (ls: any[]) => ls,
} as any;

const mockCtx: MarketplaceContext = {
  sellerId: 'seller-1',
  auth0Id: 'auth0|seller-1',
  displayName: 'Seller',
  email: 'seller@test.com',
  avatarUrl: null,
} as any;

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

type UseCaseOverrides = {
  browseListings?: any;
  getListingById?: any;
  getMyListings?: any;
  createListing?: any;
  updateListing?: any;
  publishListing?: any;
  unlistListing?: any;
  deleteListing?: any;
  downloadPackage?: any;
};

function buildRouter(overrides: UseCaseOverrides = {}) {
  return new ListingRouter(
    overrides.browseListings ??
      ({ execute: async () => ({ listings: [mockListing], total: 1, page: 1 }) } as any),
    overrides.getListingById ?? ({ execute: async () => mockListing } as any),
    overrides.getMyListings ?? ({ execute: async () => [mockListing] } as any),
    overrides.createListing ?? ({ execute: async () => mockListing } as any),
    overrides.updateListing ?? ({ execute: async () => mockListing } as any),
    overrides.publishListing ?? ({ execute: async () => mockListing } as any),
    overrides.unlistListing ?? ({ execute: async () => mockListing } as any),
    overrides.deleteListing ?? ({ execute: async () => undefined } as any),
    overrides.downloadPackage ?? ({ execute: async () => ({}) } as any),
    mockFormatter,
  );
}

describe('ListingRouter', () => {
  it('delegates browseListings to use-case', async () => {
    const router = buildRouter();
    const result = await router.browseListings({ page: 1, limit: 20 });
    expect(result.total).toBe(1);
  });

  it('delegates getListingById to use-case', async () => {
    const router = buildRouter();
    const result = await router.getListingById('listing-1');
    expect(result.id).toBe('listing-1');
  });

  it('delegates createListing to use-case with sellerId from context', async () => {
    const created = { ...mockListing, status: 'draft' };
    const router = buildRouter({
      createListing: { execute: async () => created },
    });
    const result = await router.createListing(mockCtx, {
      type: 'agent',
      title: 'New',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: {},
    } as any);
    expect(result.status).toBe('draft');
  });

  it('delegates publishListing to use-case', async () => {
    const router = buildRouter();
    const result = await router.publishListing(mockCtx, 'listing-1');
    expect(result.status).toBe('published');
  });

  it('delegates deleteListing to use-case', async () => {
    const router = buildRouter();
    await router.deleteListing(mockCtx, 'listing-1');
  });

  it('delegates downloadPackage to use-case', async () => {
    const router = buildRouter({
      downloadPackage: { execute: async () => ({ version: '1.0' }) },
    });
    const result = await router.downloadPackage('listing-1');
    expect(result).toEqual({ version: '1.0' });
  });
});
