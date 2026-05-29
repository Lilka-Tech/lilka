import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ListingRouter } from '@/server/marketplace/listings/inbound/routers/listing.router';
import { ListingsModule } from '@/server/marketplace/listings/listings.module';
import { MarketplaceUserService } from '@/server/marketplace/users/domain/services/marketplace-user.service';
import { UsersModule } from '@/server/marketplace/users/users.module';
import { createTestApp } from './setup';

let app: any;
let listingRouter: ListingRouter;
let userService: MarketplaceUserService;
let sellerId: string;

const validAgentPackage = {
  manifestVersion: '1.0' as const,
  semver: '1.0.0',
  entrypoint: { kind: 'agent' as const, name: 'Router Integration Agent' },
  type: 'agent' as const,
  exportedAt: '2026-01-01T00:00:00.000Z',
  agent: {
    name: 'Router Integration Agent',
    description: 'Test agent for router integration',
    systemPrompt: 'You are a test agent',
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

beforeAll(async () => {
  ({ app } = await createTestApp([ListingsModule, UsersModule]));
  listingRouter = app.get(ListingRouter);
  userService = app.get(MarketplaceUserService);

  const user = await userService.getOrCreateUser('auth0|router-seller', 'Router Seller', 'router@test.com', null);
  sellerId = user.id;
});

afterAll(async () => {
  await app.close();
});

describe('ListingRouter integration', () => {
  let listingId: string;

  it('creates a listing through router', async () => {
    const listing = await listingRouter.createListing(
      { userId: sellerId },
      {
        type: 'agent',
        title: 'Router Test Agent',
        description: 'Created through router integration test',
        tags: ['test', 'router'],
        price: 1000,
        currency: 'usd',
        packageJson: validAgentPackage,
      },
    );

    expect(listing.id).toBeDefined();
    expect(listing.status).toBe('draft');
    listingId = listing.id;
  });

  it('hides draft listing from public getListingById', async () => {
    const listing = await listingRouter.getListingById(listingId);
    expect(listing).toBeNull();
  });

  it('appears in my listings', async () => {
    const myListings = await listingRouter.getMyListings({ userId: sellerId });
    expect(myListings.some((l) => l.id === listingId)).toBe(true);
  });

  it('publishes listing through router', async () => {
    const result = await listingRouter.publishListing({ userId: sellerId }, { id: listingId });
    expect(result.success).toBe(true);

    const listing = await listingRouter.getListingById(listingId);
    expect(listing).not.toBeNull();
    expect(listing!.status).toBe('published');
  });

  it('browses published listings', async () => {
    const result = await listingRouter.browseListings({ page: 1, limit: 10 });
    expect(result.total).toBeGreaterThanOrEqual(1);
    expect(result.listings.some((l) => l.id === listingId)).toBe(true);
  });

  it('unlists and deletes listing through router', async () => {
    await listingRouter.unlistListing({ userId: sellerId }, { id: listingId });
    const hidden = await listingRouter.getListingById(listingId);
    expect(hidden).toBeNull();

    await listingRouter.deleteListing({ userId: sellerId }, { id: listingId });

    const result = await listingRouter.getListingById(listingId);
    expect(result).toBeNull();
  });
});
