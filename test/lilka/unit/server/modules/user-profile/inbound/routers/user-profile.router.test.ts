import { describe, expect, it } from 'bun:test';
import { UserProfileRouter } from '@/server/modules/lilka/user-profile/inbound/routers/user-profile.router';

describe('UserProfileRouter', () => {
  it('delegates queryProfile to service', async () => {
    const mockProfile = { id: '1', isLinked: false };
    const router = new UserProfileRouter({
      getOrCreateProfile: async () => mockProfile,
    } as any);
    const result = await router.queryProfile();
    expect(result).toEqual(mockProfile as any);
  });

  it('delegates linkProfile to service', async () => {
    const mockProfile = { id: '1', isLinked: true, auth0Id: 'test' };
    const router = new UserProfileRouter({
      linkProfile: async () => mockProfile,
    } as any);
    const result = await router.linkProfile({
      auth0Id: 'test',
      email: 'a@b.com',
      name: 'Test',
      avatarUrl: null,
    });
    expect(result).toEqual(mockProfile as any);
  });

  it('delegates unlinkProfile to service', async () => {
    const mockProfile = { id: '1', isLinked: false };
    const router = new UserProfileRouter({
      unlinkProfile: async () => mockProfile,
    } as any);
    const result = await router.unlinkProfile();
    expect(result).toEqual(mockProfile as any);
  });
});
