import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { UserRouter } from '@/server/api/users/inbound/routers/user.router';
import { UsersModule } from '@/server/api/users/users.module';
import { createTestApp } from './setup';

let app: any;
let userRouter: UserRouter;

const mockContext = {
  externalIdentity: 'auth0|test-user',
  displayName: 'Test User',
  email: 'test@example.com',
  avatarUrl: null,
  userId: null,
};

beforeAll(async () => {
  ({ app } = await createTestApp([UsersModule]));
  userRouter = app.get(UserRouter);
});

afterAll(async () => {
  await app.close();
});

describe('UserRouter integration', () => {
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
    expect('email' in seller).toBe(false);
  });

});
