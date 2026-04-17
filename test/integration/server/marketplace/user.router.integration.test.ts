import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MarketplaceUserRouter } from '@/server/marketplace/users/inbound/routers/marketplace-user.router';
import { UsersModule } from '@/server/marketplace/users/users.module';
import { createTestApp } from './setup';

let app: any;
let userRouter: MarketplaceUserRouter;

const mockContext = {
  auth0Id: 'auth0|test-user',
  displayName: 'Test User',
  email: 'test@example.com',
  avatarUrl: null,
  sellerId: 'test-seller-id',
};

beforeAll(async () => {
  ({ app } = await createTestApp([UsersModule]));
  userRouter = app.get(MarketplaceUserRouter);
});

afterAll(async () => {
  await app.close();
});

describe('MarketplaceUserRouter integration', () => {
  it('gets my profile through router', async () => {
    const profile = await userRouter.getMyProfile(mockContext as any);
    expect(profile.displayName).toBe('Test User');
    expect(profile.email).toBe('test@example.com');
  });

  it('updates my profile through router', async () => {
    const updated = await userRouter.updateMyProfile(mockContext as any, {
      displayName: 'Updated User',
      bio: 'New bio',
    });
    expect(updated.displayName).toBe('Updated User');
    expect(updated.bio).toBe('New bio');
  });

  it('gets seller profile by id', async () => {
    const myProfile = await userRouter.getMyProfile(mockContext as any);
    const seller = await userRouter.getSellerProfile(myProfile.id);
    expect(seller.id).toBe(myProfile.id);
    expect(seller.displayName).toBe('Updated User');
  });
});
