import { describe, expect, it } from 'bun:test';
import { MarketplaceUserFormatter } from '@server/marketplace/users/inbound/formatters/marketplace-user.formatter';
import type { MarketplaceContextData } from '@server/marketplace/users/inbound/middlewares/marketplace-trpc.context';
import { MarketplaceUserRouter } from '@server/marketplace/users/inbound/routers/marketplace-user.router';

const formatter = new MarketplaceUserFormatter();

const mockCtx: MarketplaceContextData = {
  userId: 'uuid-seller-1',
  externalIdentity: 'auth0|1',
  displayName: 'Test',
  email: 'test@test.com',
  avatarUrl: null,
};

describe('MarketplaceUserRouter', () => {
  it('delegates getMyProfile to service', async () => {
    const mockUser = {
      id: '1',
      externalIdentity: 'auth0|1',
      displayName: 'Test',
      email: 'test@test.com',
      avatarUrl: null,
      bio: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const router = new MarketplaceUserRouter(
      {
        getOrCreateUser: async () => mockUser,
      } as any,
      formatter,
    );
    const result = await router.getMyProfile(mockCtx);
    expect(result).toEqual(formatter.toMarketplaceUserResponse(mockUser as any));
  });

  it('delegates updateMyProfile to service', async () => {
    const mockUser = {
      id: '1',
      externalIdentity: 'auth0|1',
      displayName: 'Updated',
      email: 'test@test.com',
      avatarUrl: null,
      bio: 'Hi',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const router = new MarketplaceUserRouter(
      {
        updateProfile: async () => mockUser,
      } as any,
      formatter,
    );
    const result = await router.updateMyProfile(mockCtx, {
      displayName: 'Updated',
      bio: 'Hi',
    });
    expect(result).toEqual(formatter.toMarketplaceUserResponse(mockUser as any));
  });

  it('delegates getSellerProfile to service', async () => {
    const mockSeller = {
      id: '1',
      externalIdentity: 'auth0|seller',
      displayName: 'Seller',
      email: 's@s.com',
      avatarUrl: null,
      bio: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      listingsCount: 5,
    };
    const router = new MarketplaceUserRouter(
      {
        getSellerProfile: async () => mockSeller,
      } as any,
      formatter,
    );
    const result = await router.getSellerProfile('seller-1');
    expect(result).toEqual(formatter.toSellerProfileResponse(mockSeller as any));
    expect('email' in result).toBe(false);
  });
});
