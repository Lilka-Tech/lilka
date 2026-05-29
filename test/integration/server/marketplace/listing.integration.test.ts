import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { BrowseListingsUseCase } from '@server/marketplace/listings/domain/use-cases/browse-listings.use-case';
import { CreateListingUseCase } from '@server/marketplace/listings/domain/use-cases/create-listing.use-case';
import { DeleteListingUseCase } from '@server/marketplace/listings/domain/use-cases/delete-listing.use-case';
import { DownloadPackageUseCase } from '@server/marketplace/listings/domain/use-cases/download-package.use-case';
import { GetListingByIdUseCase } from '@server/marketplace/listings/domain/use-cases/get-listing-by-id.use-case';
import { PublishListingUseCase } from '@server/marketplace/listings/domain/use-cases/publish-listing.use-case';
import { UnlistListingUseCase } from '@server/marketplace/listings/domain/use-cases/unlist-listing.use-case';
import { UpdateListingUseCase } from '@server/marketplace/listings/domain/use-cases/update-listing.use-case';
import { ListingsModule } from '@server/marketplace/listings/listings.module';
import { MarketplaceUserService } from '@server/marketplace/users/domain/services/marketplace-user.service';
import { UsersModule } from '@server/marketplace/users/users.module';
import { createTestApp } from './setup';

const validAgentPackage = {
  manifestVersion: '1.0' as const,
  semver: '1.0.0',
  entrypoint: { kind: 'agent' as const, name: 'Integration Agent' },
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
let browseListings: BrowseListingsUseCase;
let getListingById: GetListingByIdUseCase;
let createListing: CreateListingUseCase;
let updateListing: UpdateListingUseCase;
let publishListing: PublishListingUseCase;
let unlistListing: UnlistListingUseCase;
let deleteListing: DeleteListingUseCase;
let downloadPackage: DownloadPackageUseCase;
let sellerId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([ListingsModule, UsersModule]));
  userService = app.get(MarketplaceUserService);
  browseListings = app.get(BrowseListingsUseCase);
  getListingById = app.get(GetListingByIdUseCase);
  createListing = app.get(CreateListingUseCase);
  updateListing = app.get(UpdateListingUseCase);
  publishListing = app.get(PublishListingUseCase);
  unlistListing = app.get(UnlistListingUseCase);
  deleteListing = app.get(DeleteListingUseCase);
  downloadPackage = app.get(DownloadPackageUseCase);

  const seller = await userService.getOrCreateUser('auth0|seller', 'Test Seller', 'seller@test.com', null);
  sellerId = seller.id;
});

afterAll(async () => {
  await app.close();
});

describe('Listing lifecycle integration', () => {
  let listingId: string;

  it('creates a draft listing', async () => {
    const listing = await createListing.execute(sellerId, {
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
    const updated = await updateListing.execute(sellerId, {
      id: listingId,
      title: 'Updated Agent Title',
      tags: ['test', 'updated'],
    });

    expect(updated.title).toBe('Updated Agent Title');
    expect(updated.tags).toEqual(['test', 'updated']);
  });

  it('publishes the listing', async () => {
    const published = await publishListing.execute(sellerId, listingId);

    expect(published.status).toBe('published');
    expect(published.publishedAt).toBeDefined();
  });

  it('appears in browse results', async () => {
    const result = await browseListings.execute({ page: 1, limit: 20 });

    expect(result.total).toBe(1);
    expect(result.listings[0].id).toBe(listingId);
  });

  it('filters browse by type', async () => {
    const agentResults = await browseListings.execute({ page: 1, limit: 20, type: 'agent' });
    const skillResults = await browseListings.execute({ page: 1, limit: 20, type: 'skill' });

    expect(agentResults.total).toBe(1);
    expect(skillResults.total).toBe(0);
  });

  it('downloads package and increments counter', async () => {
    const pkg = await downloadPackage.execute(listingId, sellerId);

    expect(pkg.type).toBe('agent');
    if (pkg.type !== 'agent') throw new Error('Expected agent package');
    expect(pkg.agent?.name).toBe('Integration Agent');

    const [listing, listingError] = await getListingById.execute(listingId);
    if (listingError) throw listingError;
    expect(listing!.downloadCount).toBe(1);
  });

  it('downloads again — counter increments to 2', async () => {
    await downloadPackage.execute(listingId, sellerId);

    const [listing, listingError] = await getListingById.execute(listingId);
    if (listingError) throw listingError;
    expect(listing!.downloadCount).toBe(2);
  });

  it('rejects delete of published listing', async () => {
    await expect(deleteListing.execute(sellerId, listingId)).rejects.toThrow('Cannot delete');
  });

  it('unlists the listing — hidden from browse', async () => {
    const unlisted = await unlistListing.execute(sellerId, listingId);
    expect(unlisted.status).toBe('unlisted');

    const browseResult = await browseListings.execute({ page: 1, limit: 20 });
    expect(browseResult.total).toBe(0);
  });

  it('deletes the unlisted listing', async () => {
    await deleteListing.execute(sellerId, listingId);

    const [deleted, deleteError] = await getListingById.execute(listingId);
    expect(deleted).toBeNull();
    expect(deleteError).toBeDefined();
    expect(deleteError!.message).toContain('not found');
  });

  it('seller profile shows correct listing count', async () => {
    const newListing = await createListing.execute(sellerId, {
      type: 'agent',
      title: 'Published Agent',
      description: 'For count test',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validAgentPackage,
    });
    await publishListing.execute(sellerId, newListing.id);

    const profile = await userService.getSellerProfile(sellerId);
    expect(profile.listingsCount).toBe(1);
  });
});
