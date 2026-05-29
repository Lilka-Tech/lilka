import { describe, expect, it } from 'bun:test';
import { MarketplaceUserService } from '@server/marketplace/users/domain/services/marketplace-user.service';
import { GetOrCreateMarketplaceUserUseCase } from '@server/marketplace/users/domain/use-cases/get-or-create-marketplace-user.use-case';
import { GetSellerProfileUseCase } from '@server/marketplace/users/domain/use-cases/get-seller-profile.use-case';
import { UpdateMarketplaceUserProfileUseCase } from '@server/marketplace/users/domain/use-cases/update-marketplace-user-profile.use-case';

const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as any;

function makeMockRepo(listingsCount = 0) {
  const store = new Map<string, any>();

  return {
    findByExternalIdentity: async (externalIdentity: string) => {
      for (const user of store.values()) {
        if (user.externalIdentity === externalIdentity) return user;
      }
      return null;
    },
    findById: async (id: string) => store.get(id) ?? null,
    createDraft: (data: any) => ({
      id: `user-${store.size + 1}`,
      externalIdentity: data.externalIdentity,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    }),
    save: async (entity: any) => {
      entity.updatedAt = new Date();
      store.set(entity.id, entity);
      return entity;
    },
    countPublishedListingsBySeller: async () => listingsCount,
  } as any;
}

function makeService(listingsCount = 0) {
  const repo = makeMockRepo(listingsCount);
  const listingLookup = { countPublishedBySeller: async () => listingsCount } as any;
  const getOrCreate = new GetOrCreateMarketplaceUserUseCase(noopLogger, repo);
  const updateProfile = new UpdateMarketplaceUserProfileUseCase(noopLogger, repo);
  const getSellerProfile = new GetSellerProfileUseCase(noopLogger, repo, listingLookup);
  return new MarketplaceUserService(getOrCreate, updateProfile, getSellerProfile);
}

describe('MarketplaceUserService', () => {
  it('creates user on first getOrCreate call', async () => {
    const service = makeService();
    const user = await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    expect(user.externalIdentity).toBe('auth0|123');
    expect(user.displayName).toBe('Test User');
    expect(user.email).toBe('test@example.com');
  });

  it('returns existing user on subsequent getOrCreate call', async () => {
    const service = makeService();
    const first = await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    const second = await service.getOrCreateUser('auth0|123', 'Updated Name', 'new@example.com', null);
    expect(first.id).toBe(second.id);
    expect(second.displayName).toBe('Test User');
  });

  it('updates user profile', async () => {
    const service = makeService();
    await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    const updated = await service.updateProfile('auth0|123', {
      displayName: 'New Name',
      bio: 'Hello',
    });
    expect(updated.displayName).toBe('New Name');
    expect(updated.bio).toBe('Hello');
  });

  it('throws when updating profile for non-existent user', async () => {
    const service = makeService();
    await expect(service.updateProfile('auth0|999', { displayName: 'X' })).rejects.toThrow('User not found');
  });

  it('returns seller profile with listingsCount', async () => {
    const service = makeService(3);
    await service.getOrCreateUser('auth0|123', 'Seller', 'seller@example.com', null);
    const profile = await service.getSellerProfile('user-1');
    expect(profile.displayName).toBe('Seller');
    expect(profile.listingsCount).toBe(3);
  });

  it('throws when getting non-existent seller profile', async () => {
    const service = makeService();
    await expect(service.getSellerProfile('non-existent')).rejects.toThrow('Seller not found');
  });
});
