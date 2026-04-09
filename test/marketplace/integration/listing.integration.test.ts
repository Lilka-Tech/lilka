import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { ListingService } from '../../../src/server/modules/marketplace/listings/domain/services/listing.service';
import { ListingsModule } from '../../../src/server/modules/marketplace/listings/listings.module';
import { MarketplaceUserService } from '../../../src/server/modules/marketplace/users/domain/services/marketplace-user.service';
import { UsersModule } from '../../../src/server/modules/marketplace/users/users.module';
import { createTestApp } from '../setup';

const validAgentPackage = {
  version: '1.0' as const,
  type: 'agent' as const,
  exportedAt: '2026-01-01T00:00:00.000Z',
  agent: {
    name: 'Integration Agent',
    description: 'Test agent for integration',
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

let app: INestApplication;
let userService: MarketplaceUserService;
let listingService: ListingService;
let sellerId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([ListingsModule, UsersModule]));
  userService = app.get(MarketplaceUserService);
  listingService = app.get(ListingService);

  const seller = await userService.getOrCreateUser(
    'auth0|seller',
    'Test Seller',
    'seller@test.com',
    null,
  );
  sellerId = seller.id;
});

afterAll(async () => {
  await app.close();
});

describe('Listing lifecycle integration', () => {
  let listingId: string;

  it('creates a draft listing', async () => {
    const listing = await listingService.createListing(sellerId, {
      type: 'agent',
      title: 'Integration Test Agent',
      description: 'An agent created during integration testing',
      tags: ['test', 'integration'],
      price: 1500,
      currency: 'usd',
      packageJson: validAgentPackage,
    });

    listingId = listing.id;
    expect(listing.status).toBe('draft');
    expect(listing.sellerId).toBe(sellerId);
    expect(listing.price).toBe(1500);
  });

  it('updates the listing', async () => {
    const updated = await listingService.updateListing(sellerId, {
      id: listingId,
      title: 'Updated Agent Title',
      tags: ['test', 'updated'],
    });

    expect(updated.title).toBe('Updated Agent Title');
    expect(updated.tags).toEqual(['test', 'updated']);
  });

  it('publishes the listing', async () => {
    const published = await listingService.publishListing(sellerId, listingId);

    expect(published.status).toBe('published');
    expect(published.publishedAt).toBeDefined();
  });

  it('appears in browse results', async () => {
    const result = await listingService.browseListings({ page: 1, limit: 20 });

    expect(result.total).toBe(1);
    expect(result.listings[0].id).toBe(listingId);
  });

  it('filters browse by type', async () => {
    const agentResults = await listingService.browseListings({ page: 1, limit: 20, type: 'agent' });
    const skillResults = await listingService.browseListings({ page: 1, limit: 20, type: 'skill' });

    expect(agentResults.total).toBe(1);
    expect(skillResults.total).toBe(0);
  });

  it('downloads package and increments counter', async () => {
    const pkg = await listingService.downloadPackage(listingId);

    expect(pkg.type).toBe('agent');
    expect(pkg.agent.name).toBe('Integration Agent');

    const listing = await listingService.getListingById(listingId);
    expect(listing.downloadCount).toBe(1);
  });

  it('downloads again — counter increments to 2', async () => {
    await listingService.downloadPackage(listingId);

    const listing = await listingService.getListingById(listingId);
    expect(listing.downloadCount).toBe(2);
  });

  it('rejects delete of published listing', async () => {
    await expect(listingService.deleteListing(sellerId, listingId)).rejects.toThrow(
      'Cannot delete',
    );
  });

  it('unlists the listing — hidden from browse', async () => {
    const unlisted = await listingService.unlistListing(sellerId, listingId);
    expect(unlisted.status).toBe('unlisted');

    const browseResult = await listingService.browseListings({ page: 1, limit: 20 });
    expect(browseResult.total).toBe(0);
  });

  it('deletes the unlisted listing', async () => {
    await listingService.deleteListing(sellerId, listingId);

    await expect(listingService.getListingById(listingId)).rejects.toThrow('not found');
  });

  it('seller profile shows correct listing count', async () => {
    const newListing = await listingService.createListing(sellerId, {
      type: 'agent',
      title: 'Published Agent',
      description: 'For count test',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validAgentPackage,
    });
    await listingService.publishListing(sellerId, newListing.id);

    const profile = await userService.getSellerProfile(sellerId);
    expect(profile.listingsCount).toBe(1);
  });
});
