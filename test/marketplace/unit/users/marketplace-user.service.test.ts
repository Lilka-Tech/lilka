import { describe, expect, it } from 'bun:test';
import { MarketplaceUserService } from '../../../../src/server/modules/marketplace/users/domain/services/marketplace-user.service';

function makeMockListingRepo(count = 0) {
  return {
    count: async () => count,
  } as any;
}

function makeMockUserRepo() {
  const store = new Map<string, any>();

  return {
    findOne: async ({ where }: any) => {
      if (where.auth0Id) {
        for (const user of store.values()) {
          if (user.auth0Id === where.auth0Id) return user;
        }
      }
      if (where.id) return store.get(where.id) ?? null;
      return null;
    },
    create: (data: any) => ({
      id: `user-${store.size + 1}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    }),
    save: async (entity: any) => {
      entity.updatedAt = new Date();
      store.set(entity.id, entity);
      return entity;
    },
  } as any;
}

describe('MarketplaceUserService', () => {
  it('creates user on first getOrCreate call', async () => {
    const repo = makeMockUserRepo();
    const service = new MarketplaceUserService(repo, makeMockListingRepo());
    const user = await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    expect(user.auth0Id).toBe('auth0|123');
    expect(user.displayName).toBe('Test User');
    expect(user.email).toBe('test@example.com');
  });

  it('returns existing user on subsequent getOrCreate call', async () => {
    const repo = makeMockUserRepo();
    const service = new MarketplaceUserService(repo, makeMockListingRepo());
    const first = await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    const second = await service.getOrCreateUser(
      'auth0|123',
      'Updated Name',
      'new@example.com',
      null,
    );
    expect(first.id).toBe(second.id);
    expect(second.displayName).toBe('Test User');
  });

  it('updates user profile', async () => {
    const repo = makeMockUserRepo();
    const service = new MarketplaceUserService(repo, makeMockListingRepo());
    await service.getOrCreateUser('auth0|123', 'Test User', 'test@example.com', null);
    const updated = await service.updateProfile('auth0|123', {
      displayName: 'New Name',
      bio: 'Hello',
    });
    expect(updated.displayName).toBe('New Name');
    expect(updated.bio).toBe('Hello');
  });

  it('throws when updating profile for non-existent user', async () => {
    const repo = makeMockUserRepo();
    const service = new MarketplaceUserService(repo, makeMockListingRepo());
    await expect(service.updateProfile('auth0|999', { displayName: 'X' })).rejects.toThrow(
      'User not found',
    );
  });

  it('returns seller profile with listingsCount', async () => {
    const repo = makeMockUserRepo();
    const service = new MarketplaceUserService(repo, makeMockListingRepo(3));
    await service.getOrCreateUser('auth0|123', 'Seller', 'seller@example.com', null);
    const profile = await service.getSellerProfile('user-1');
    expect(profile.displayName).toBe('Seller');
    expect(profile.listingsCount).toBe(3);
  });

  it('throws when getting non-existent seller profile', async () => {
    const repo = makeMockUserRepo();
    const service = new MarketplaceUserService(repo, makeMockListingRepo());
    await expect(service.getSellerProfile('non-existent')).rejects.toThrow('Seller not found');
  });
});
