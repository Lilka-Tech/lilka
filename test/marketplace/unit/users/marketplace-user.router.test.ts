import { describe, expect, it } from 'bun:test';
import { MarketplaceUserRouter } from '../../../../src/server/marketplace/users/inbound/routers/marketplace-user.router';
import type { MarketplaceContextData } from '../../../../src/server/marketplace/users/inbound/middlewares/marketplace-trpc.context';

const mockCtx: MarketplaceContextData = {
  sellerId: 'uuid-seller-1',
  auth0Id: 'auth0|1',
  displayName: 'Test',
  email: 'test@test.com',
  avatarUrl: null,
};

describe('MarketplaceUserRouter', () => {
  it('delegates getMyProfile to service', async () => {
    const mockUser = {
      id: '1',
      auth0Id: 'auth0|1',
      displayName: 'Test',
      email: 'test@test.com',
      avatarUrl: null,
      bio: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const router = new MarketplaceUserRouter({
      getOrCreateUser: async () => mockUser,
    } as any);
    const result = await router.getMyProfile(mockCtx);
    expect(result).toEqual(mockUser);
  });

  it('delegates updateMyProfile to service', async () => {
    const mockUser = {
      id: '1',
      auth0Id: 'auth0|1',
      displayName: 'Updated',
      email: 'test@test.com',
      avatarUrl: null,
      bio: 'Hi',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const router = new MarketplaceUserRouter({
      updateProfile: async () => mockUser,
    } as any);
    const result = await router.updateMyProfile(mockCtx, {
      displayName: 'Updated',
      bio: 'Hi',
    });
    expect(result).toEqual(mockUser);
  });

  it('delegates getSellerProfile to service', async () => {
    const mockSeller = {
      id: '1',
      auth0Id: 'auth0|seller',
      displayName: 'Seller',
      email: 's@s.com',
      avatarUrl: null,
      bio: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      listingsCount: 5,
    };
    const router = new MarketplaceUserRouter({
      getSellerProfile: async () => mockSeller,
    } as any);
    const result = await router.getSellerProfile('seller-1');
    expect(result).toEqual(mockSeller);
  });
});
