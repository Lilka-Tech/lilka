import { describe, expect, it } from 'bun:test';
import type { ListingRepository } from '@server/marketplace/listings/domain/repositories/listing.repository';
import { BrowseListingsUseCase } from '@server/marketplace/listings/domain/use-cases/browse-listings.use-case';
import { CreateListingUseCase } from '@server/marketplace/listings/domain/use-cases/create-listing.use-case';
import { DeleteListingUseCase } from '@server/marketplace/listings/domain/use-cases/delete-listing.use-case';
import { DownloadPackageUseCase } from '@server/marketplace/listings/domain/use-cases/download-package.use-case';
import { GetListingByIdUseCase } from '@server/marketplace/listings/domain/use-cases/get-listing-by-id.use-case';
import { GetMyListingsUseCase } from '@server/marketplace/listings/domain/use-cases/get-my-listings.use-case';
import { PublishListingUseCase } from '@server/marketplace/listings/domain/use-cases/publish-listing.use-case';
import { UnlistListingUseCase } from '@server/marketplace/listings/domain/use-cases/unlist-listing.use-case';
import { UpdateListingUseCase } from '@server/marketplace/listings/domain/use-cases/update-listing.use-case';
import { PackageArtifactAccessAdapter } from '@server/marketplace/packages/outbound/adapters/package-artifact-access.adapter';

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

const noopLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  trace: () => {},
  fatal: () => {},
} as any;

function makeMockListingRepo() {
  const store = new Map<string, any>();
  let counter = 0;

  return {
    findById: async (id: string) => {
      return store.get(id) ?? null;
    },
    findByIdWithSeller: async (id: string) => {
      const listing = store.get(id) ?? null;
      if (listing) {
        listing.seller = { id: listing.sellerId, displayName: 'Test Seller', avatarUrl: null };
      }
      return listing;
    },
    findPublishedByIdWithSeller: async (id: string) => {
      const listing = store.get(id) ?? null;
      if (!listing || listing.status !== 'published') return null;
      listing.seller = { id: listing.sellerId, displayName: 'Test Seller', avatarUrl: null };
      return listing;
    },
    findBySellerId: async (sellerId: string) => {
      return [...store.values()].filter((listing) => listing.sellerId === sellerId);
    },
    browsePublished: async ({ type, page, limit }: any) => {
      const results = [...store.values()].filter((listing) => {
        if (listing.status !== 'published') return false;
        if (type && listing.type !== type) return false;
        return true;
      });
      return {
        listings: results.slice((page - 1) * limit, page * limit),
        total: results.length,
      };
    },
    createDraft: (data: any) => {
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
    incrementDownloadCount: async (id: string) => {
      const entity = store.get(id);
      if (entity) {
        entity.downloadCount = (entity.downloadCount ?? 0) + 1;
        store.set(id, entity);
      }
    },
    _store: store,
  } as any;
}

type Wired = {
  repo: ReturnType<typeof makeMockListingRepo>;
  browse: BrowseListingsUseCase;
  getById: GetListingByIdUseCase;
  getMy: GetMyListingsUseCase;
  create: CreateListingUseCase;
  update: UpdateListingUseCase;
  publish: PublishListingUseCase;
  unlist: UnlistListingUseCase;
  del: DeleteListingUseCase;
  download: DownloadPackageUseCase;
};

function wire(): Wired {
  const repo = makeMockListingRepo() as unknown as ListingRepository & {
    _store: Map<string, any>;
  };
  const getById = new GetListingByIdUseCase(repo, noopLogger);
  const packageArtifactAccess = new PackageArtifactAccessAdapter();
  return {
    repo: repo as any,
    browse: new BrowseListingsUseCase(repo, noopLogger),
    getById,
    getMy: new GetMyListingsUseCase(repo, noopLogger),
    create: new CreateListingUseCase(repo, getById, noopLogger),
    update: new UpdateListingUseCase(repo, getById, noopLogger),
    publish: new PublishListingUseCase(repo, getById, noopLogger),
    unlist: new UnlistListingUseCase(repo, getById, noopLogger),
    del: new DeleteListingUseCase(repo, noopLogger),
    download: new DownloadPackageUseCase(repo, packageArtifactAccess, noopLogger),
  };
}

describe('Listings use-cases', () => {
  it('creates a draft listing', async () => {
    const w = wire();
    const listing = await w.create.execute('seller-1', {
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
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Original',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    const updated = await w.update.execute('seller-1', {
      id: 'listing-1',
      title: 'Updated Title',
    });
    expect(updated.title).toBe('Updated Title');
  });

  it('rejects update from non-owner', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await expect(w.update.execute('seller-2', { id: 'listing-1', title: 'Hack' })).rejects.toThrow('Forbidden');
  });

  it('publishes a draft listing with valid package', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    const published = await w.publish.execute('seller-1', 'listing-1');
    expect(published.status).toBe('published');
    expect(published.publishedAt).toBeDefined();
  });

  it('rejects packageJson updates after a listing is published', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-1');

    await expect(
      w.update.execute('seller-1', {
        id: 'listing-1',
        packageJson: { ...validPackageJson, semver: '2.0.0' },
      }),
    ).rejects.toThrow('Published listing package is immutable');
  });

  it('rejects publish when type mismatches packageJson', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agency',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await expect(w.publish.execute('seller-1', 'listing-1')).rejects.toThrow();
  });

  it('unlists a published listing', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-1');
    const unlisted = await w.unlist.execute('seller-1', 'listing-1');
    expect(unlisted.status).toBe('unlisted');
  });

  it('deletes a draft listing', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.del.execute('seller-1', 'listing-1');
    expect(w.repo._store.size).toBe(0);
  });

  it('rejects delete of published listing', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-1');
    await expect(w.del.execute('seller-1', 'listing-1')).rejects.toThrow('Cannot delete');
  });

  it('downloads package and increments counter', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-1');
    const pkg = await w.download.execute('listing-1');
    expect(pkg).toEqual(validPackageJson);
    expect(w.repo._store.get('listing-1').downloadCount).toBe(1);
  });

  it('rejects invalid package download and does not increment counter', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Test',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-1');
    w.repo._store.get('listing-1').packageJson = { invalid: true };

    await expect(w.download.execute('listing-1')).rejects.toThrow('Invalid marketplace artifact');
    expect(w.repo._store.get('listing-1').downloadCount).toBe(0);
  });

  it('rejects draft download without entitlement and does not increment counter', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Draft',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });

    await expect(w.download.execute('listing-1', 'seller-2')).rejects.toThrow('Download entitlement required');
    expect(w.repo._store.get('listing-1').downloadCount).toBe(0);
  });

  it('rejects unlisted download without entitlement and does not increment counter', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Unlisted',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-1');
    await w.unlist.execute('seller-1', 'listing-1');

    await expect(w.download.execute('listing-1', 'seller-2')).rejects.toThrow('Download entitlement required');
    expect(w.repo._store.get('listing-1').downloadCount).toBe(0);
  });

  it('rejects paid listing download from another seller and does not increment counter', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Paid',
      description: 'desc',
      tags: [],
      price: 1000,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-1');

    await expect(w.download.execute('listing-1', 'seller-2')).rejects.toThrow('Download entitlement required');
    expect(w.repo._store.get('listing-1').downloadCount).toBe(0);
  });

  it('keeps package artifact entitlement and validation outside the listing download use case', async () => {
    const service = new PackageArtifactAccessAdapter();
    const listing = {
      id: 'listing-1',
      sellerId: 'seller-1',
      status: 'published' as const,
      price: 0,
      type: 'agent' as const,
      packageJson: validPackageJson,
    };

    service.authorize(listing, null);
    expect(service.readArtifact(listing)).toEqual(validPackageJson);
  });

  it('lets the owner download a paid draft listing', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Owner Draft',
      description: 'desc',
      tags: [],
      price: 1000,
      currency: 'usd',
      packageJson: validPackageJson,
    });

    const pkg = await w.download.execute('listing-1', 'seller-1');
    expect(pkg).toEqual(validPackageJson);
    expect(w.repo._store.get('listing-1').downloadCount).toBe(1);
  });

  it('browses only published listings with pagination', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Draft',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Published',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-2');
    const result = await w.browse.execute({ page: 1, limit: 20 });
    expect(result.total).toBe(1);
    expect(result.listings[0].title).toBe('Published');
  });

  it('returns my listings (all statuses)', async () => {
    const w = wire();
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Draft',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.create.execute('seller-1', {
      type: 'agent',
      title: 'Published',
      description: 'desc',
      tags: [],
      price: 0,
      currency: 'usd',
      packageJson: validPackageJson,
    });
    await w.publish.execute('seller-1', 'listing-2');
    const listings = await w.getMy.execute('seller-1');
    expect(listings.length).toBe(2);
  });
});
