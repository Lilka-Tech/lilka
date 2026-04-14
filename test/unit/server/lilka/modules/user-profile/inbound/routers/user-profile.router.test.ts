import { describe, expect, it } from 'bun:test';
import { UserProfileFormatter } from '@/server/lilka/user-profile/inbound/formatters/user-profile.formatter';
import { UserProfileRouter } from '@/server/lilka/user-profile/inbound/routers/user-profile.router';

const formatter = new UserProfileFormatter();

describe('UserProfileRouter', () => {
  it('delegates queryProfile to service', async () => {
    const mockProfile = {
      id: '1',
      auth0Id: null,
      email: null,
      name: null,
      avatarUrl: null,
      isLinked: false,
    };
    const router = new UserProfileRouter(
      {
        getOrCreateProfile: async () => mockProfile,
      } as any,
      formatter,
    );
    const result = await router.queryProfile();
    expect(result).toEqual(formatter.toDto(mockProfile as any));
  });

  it('delegates linkProfile to service', async () => {
    const mockProfile = {
      id: '1',
      auth0Id: 'test',
      email: 'a@b.com',
      name: 'Test',
      avatarUrl: null,
      isLinked: true,
    };
    const router = new UserProfileRouter(
      {
        linkProfile: async () => mockProfile,
      } as any,
      formatter,
    );
    const result = await router.linkProfile({
      auth0Id: 'test',
      email: 'a@b.com',
      name: 'Test',
      avatarUrl: null,
    });
    expect(result).toEqual(formatter.toDto(mockProfile as any));
  });

  it('delegates unlinkProfile to service', async () => {
    const mockProfile = {
      id: '1',
      auth0Id: null,
      email: null,
      name: null,
      avatarUrl: null,
      isLinked: false,
    };
    const router = new UserProfileRouter(
      {
        unlinkProfile: async () => mockProfile,
      } as any,
      formatter,
    );
    const result = await router.unlinkProfile();
    expect(result).toEqual(formatter.toDto(mockProfile as any));
  });
});
