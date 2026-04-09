import { describe, expect, it } from 'bun:test';
import { ListingService } from '../../../../src/server/modules/marketplace/listings/domain/services/listing.service';

const validPackageJson = {
  version: '1.0',
  type: 'agent',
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

function makeMockListingRepo() {
  const store = new Map<string, any>();
  let counter = 0;

  return {
    findOne: async ({ where, relations }: any) => {
      const listing = store.get(where.id) ?? null;
      if (listing && relations?.includes('seller')) {
        listing.seller = { id: listing.sellerId, displayName: 'Test Seller', avatarUrl: null };
      }
      return listing;
    },
    find: async ({ where, skip, take }: any) => {
      const results = [...store.values()].filter((l) => {
        if (where?.status && l.status !== where.status) return false;
        if (where?.sellerId && l.sellerId !== where.sellerId) return false;
        if (where?.type && l.type !== where.type) return false;
        return true;
      });
      return results.slice(skip ?? 0, (skip ?? 0) + (take ?? 20));
    },
    count: async ({ where }: any) => {
      return [...store.values()].filter((l) => {
        if (where?.status && l.status !== where.status) return false;
        if (where?.type && l.type !== where.type) return false;
        return true;
      }).length;
    },
    create: (data: any) => {
      counter++;
      return {
        id: `listing-${counter}`,
        downloadCount: 0,
        status: 'draft',
        publishedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
    },
    save: async (entity: any) => {
      entity.updatedAt = new Date();
      store.set(entity.id, entity);
      return entity;
    },
    delete: async (id: string) => {
      store.delete(id);
      return { affected: 1 };
    },
    increment: async (conditions: any, propertyPath: string, value: number) => {
      const entity = store.get(conditions.id);
      if (entity) {
        entity[propertyPath] = (entity[propertyPath] ?? 0) + value;
        store.set(conditions.id, entity);
      }
    },
    _store: store,
  } as any;
}

describe('ListingService', () => {
  it('creates a draft listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    const listing = await service.createListing('seller-1', {
      type: 'agent',
      title: 'My Agent',
      description: 'A great agent',
      tags: ['ai'],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    expect(listing.status).toBe('draft');
    expect(listing.sellerId).toBe('seller-1');
    expect(listing.title).toBe('My Agent');
  });

  it('updates a listing owned by seller', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Original',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    const updated = await service.updateListing('seller-1', {
      id: 'listing-1',
      title: 'Updated Title',
    });
    expect(updated.title).toBe('Updated Title');
  });

  it('rejects update from non-owner', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await expect(
      service.updateListing('seller-2', { id: 'listing-1', title: 'Hack' }),
    ).rejects.toThrow('Forbidden');
  });

  it('publishes a draft listing with valid package', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    const published = await service.publishListing('seller-1', 'listing-1');
    expect(published.status).toBe('published');
    expect(published.publishedAt).toBeDefined();
  });

  it('rejects publish when type mismatches packageJson', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agency',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await expect(service.publishListing('seller-1', 'listing-1')).rejects.toThrow();
  });

  it('unlists a published listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.publishListing('seller-1', 'listing-1');
    const unlisted = await service.unlistListing('seller-1', 'listing-1');
    expect(unlisted.status).toBe('unlisted');
  });

  it('deletes a draft listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.deleteListing('seller-1', 'listing-1');
    expect(repo._store.size).toBe(0);
  });

  it('rejects delete of published listing', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.publishListing('seller-1', 'listing-1');
    await expect(service.deleteListing('seller-1', 'listing-1')).rejects.toThrow('Cannot delete');
  });

  it('downloads package and increments counter', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.publishListing('seller-1', 'listing-1');
    const pkg = await service.downloadPackage('listing-1');
    expect(pkg).toEqual(validPackageJson);
    expect(repo._store.get('listing-1').downloadCount).toBe(1);
  });

  it('browses only published listings with pagination', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Draft',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Published',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.publishListing('seller-1', 'listing-2');
    const result = await service.browseListings({ page: 1, limit: 20 });
    expect(result.total).toBe(1);
    expect(result.listings[0].title).toBe('Published');
  });

  it('returns my listings (all statuses)', async () => {
    const repo = makeMockListingRepo();
    const service = new ListingService(repo);
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Draft',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.createListing('seller-1', {
      type: 'agent',
      title: 'Published',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await service.publishListing('seller-1', 'listing-2');
    const listings = await service.getMyListings('seller-1');
    expect(listings.length).toBe(2);
  });
});
