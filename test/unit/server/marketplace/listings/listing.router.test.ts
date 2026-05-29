import { describe, expect, it } from 'bun:test';
import { ListingFormatter } from '@server/marketplace/listings/inbound/formatters/listing.formatter';
import { ListingRouter } from '@server/marketplace/listings/inbound/routers/listing.router';

const validPackageJson = {
  manifestVersion: '1.0' as const,
  semver: '1.0.0',
  entrypoint: { kind: 'agent' as const, name: 'Test Agent' },
  type: 'agent' as const,
  exportedAt: '2026-01-01T00:00:00.000Z',
  agent: {
    name: 'Test Agent',
    description: 'desc',
    systemPrompt: 'prompt',
    temperature: null,
    maxTokens: null,
    topP: null,
    presencePenalty: null,
    frequencyPenalty: null,
    modelRef: null,
    toolRefs: [],
    skillRefs: [],
  },
  agents: [],
  skills: [],
  commands: [],
};

const listingFormatter = new ListingFormatter();

const mockCtx = { userId: 'seller-1' };
const mockPrincipalCtx = {
  userId: null,
  externalIdentity: 'auth0|seller-1',
  displayName: 'Seller',
  email: 'seller@example.com',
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

type UseCaseOverrides = Partial<{
  browse: any;
  getById: any;
  getMy: any;
  create: any;
  update: any;
  publish: any;
  unlist: any;
  del: any;
  download: any;
}>;

function buildRouter(overrides: UseCaseOverrides = {}) {
  const browse = overrides.browse ?? {
    execute: async () => ({ listings: [mockListing], total: 1, page: 1 }),
  };
  const getById = overrides.getById ?? { execute: async () => [mockListing, null], executePublic: async () => [mockListing, null] };
  const getMy = overrides.getMy ?? { execute: async () => [mockListing] };
  const create = overrides.create ?? { execute: async () => mockListing };
  const update = overrides.update ?? { execute: async () => mockListing };
  const publish = overrides.publish ?? { execute: async () => mockListing };
  const unlist = overrides.unlist ?? { execute: async () => mockListing };
  const del = overrides.del ?? { execute: async () => undefined };
  const download = overrides.download ?? { execute: async () => ({}) };
  const getOrCreateMarketplaceUserUseCase = {
    execute: async () => [{ id: 'resolved-seller-1' }, null],
  };

  return new ListingRouter(
    browse as any,
    getById as any,
    getMy as any,
    create as any,
    update as any,
    publish as any,
    unlist as any,
    del as any,
    download as any,
    listingFormatter,
    getOrCreateMarketplaceUserUseCase as any,
  );
}

describe('ListingRouter', () => {
  it('delegates browseListings to BrowseListingsUseCase', async () => {
    const router = buildRouter();
    const result = await router.browseListings({ page: 1, limit: 20 });
    expect(result.total).toBe(1);
  });

  it('delegates getListingById to GetListingByIdUseCase', async () => {
    const getById = { executePublic: async () => [mockListing, null] };
    const router = buildRouter({ getById });
    const result = await router.getListingById('listing-1');
    expect(result).not.toBeNull();
    expect(result!.id).toBe('listing-1');
    expect(result!.publisherId).toBe('seller-1');
    expect(result!.publisherName).toBe('Seller');
    expect(result!.sellerId).toBe('seller-1');
  });

  it('delegates createListing to CreateListingUseCase with userId from context', async () => {
    const created = { ...mockListing, status: 'draft' };
    const router = buildRouter({ create: { execute: async () => created } });
    const result = await router.createListing(mockCtx, {
      type: 'agent',
      title: 'New',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    expect(result.status).toBe('draft');
  });

  it('resolves userId from authenticated principal when context has no persisted user id', async () => {
    let receivedUserId: string | undefined;
    const router = buildRouter({
      create: {
        execute: async (userId: string) => {
          receivedUserId = userId;
          return { ...mockListing, sellerId: userId, status: 'draft' };
        },
      },
    });

    await router.createListing(mockPrincipalCtx, {
      type: 'agent',
      title: 'New',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });

    expect(receivedUserId).toBe('resolved-seller-1');
  });

  it('delegates publishListing to PublishListingUseCase', async () => {
    const router = buildRouter();
    const result = await router.publishListing(mockCtx, { id: 'listing-1' });
    expect(result.success).toBe(true);
  });

  it('delegates deleteListing to DeleteListingUseCase', async () => {
    const router = buildRouter();
    const result = await router.deleteListing(mockCtx, { id: 'listing-1' });
    expect(result.success).toBe(true);
  });

  it('delegates downloadPackage to DownloadPackageUseCase', async () => {
    let receivedUserId: string | null | undefined;
    const router = buildRouter({
      download: {
        execute: async (_listingId: string, userId: string | null) => {
          receivedUserId = userId;
          return validPackageJson;
        },
      },
    });
    const result = await router.downloadPackage(mockCtx, 'listing-1');
    expect(result).toEqual(validPackageJson);
    expect(receivedUserId).toBe('seller-1');
  });
});
