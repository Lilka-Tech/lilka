import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createTRPCClient, httpLink } from '@trpc/client';
import { ListingsModule } from '@/server/marketplace/listings/listings.module';
import { UsersModule } from '@/server/marketplace/users/users.module';
import { createMarketplaceE2EApp } from './setup';

let app: any;
let baseUrl: string;
let trpc: any;

const validAgentPackage = {
  manifestVersion: '1.0' as const,
  semver: '1.0.0',
  entrypoint: {
    kind: 'agent' as const,
    name: 'E2E Integration Agent',
  },
  type: 'agent' as const,
  exportedAt: '2026-01-01T00:00:00.000Z',
  agent: {
    name: 'E2E Integration Agent',
    description: 'Test agent for E2E integration',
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
  ({ app, baseUrl } = await createMarketplaceE2EApp([ListingsModule, UsersModule]));

  trpc = createTRPCClient<any>({
    links: [
      httpLink({
        url: `${baseUrl}/trpc`,
      }),
    ],
  });
});

afterAll(async () => {
  await app.close();
});

describe('Marketplace Listings E2E', () => {
  let listingId: string;

  it('creates a listing through tRPC HTTP call', async () => {
    const listing = await trpc.listingRouter.createListing.mutate({
      type: 'agent',
      title: 'E2E Test Agent',
      description: 'Created through real HTTP e2e test',
      tags: ['e2e', 'test'],
      price: 2000,
      currency: 'usd',
      packageJson: validAgentPackage,
    });

    expect(listing.id).toBeDefined();
    expect(listing.status).toBe('draft');
    listingId = listing.id;
  });

  it('queries listing through tRPC HTTP call', async () => {
    const listing = await trpc.listingRouter.getListingById.query(listingId);
    expect(listing.id).toBe(listingId);
  });

  it('appears in my listings', async () => {
    // Note: The dev fallback in context ensures we use the same DEV_USER
    const myListings = await trpc.listingRouter.getMyListings.query();
    expect(myListings.some((l: any) => l.id === listingId)).toBe(true);
  });

  it('publishes listing and appears in browse', async () => {
    await trpc.listingRouter.publishListing.mutate({ id: listingId });

    const result = await trpc.listingRouter.browseListings.query({ page: 1, limit: 10 });
    expect(result.listings.some((l: any) => l.id === listingId)).toBe(true);
  });

  it('downloads package through tRPC HTTP call', async () => {
    const pkg = await trpc.listingRouter.downloadPackage.query(listingId);
    expect(pkg.type).toBe('agent');
  });

  it('unlists and deletes through tRPC HTTP call', async () => {
    await trpc.listingRouter.unlistListing.mutate({ id: listingId });
    await trpc.listingRouter.deleteListing.mutate({ id: listingId });

    const result = await trpc.listingRouter.getListingById.query(listingId);
    expect(result).toBeNull();
  });
});
