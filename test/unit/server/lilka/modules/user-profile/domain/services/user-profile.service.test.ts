import { describe, expect, it } from 'bun:test';
import { UserProfileService } from '@/server/lilka/user-profile/domain/services/user-profile.service';

function makeMockRepo() {
  let stored: any = null;

  return {
    findFirst: async () => stored,
    createDraft: (data: any) => ({
      id: 'profile-1',
      isLinked: false,
      auth0Id: null,
      email: null,
      name: null,
      avatarUrl: null,
      ...data,
    }),
    save: async (data: any) => {
      stored = data;
      return data;
    },
    _getStored: () => stored,
  } as any;
}

describe('UserProfileService', () => {
  it('creates a new profile on first getOrCreateProfile call', async () => {
    const repo = makeMockRepo();
    const service = new UserProfileService(repo);
    const profile = await service.getOrCreateProfile();
    expect(profile.id).toBe('profile-1');
    expect(profile.isLinked).toBe(false);
    expect(profile.auth0Id).toBeNull();
    expect(profile.email).toBe('');
    expect(profile.name).toBe('');
    expect(profile.avatarUrl).toBe('');
  });

  it('returns existing profile on subsequent getOrCreateProfile calls', async () => {
    const repo = makeMockRepo();
    const service = new UserProfileService(repo);
    const first = await service.getOrCreateProfile();
    const second = await service.getOrCreateProfile();
    expect(first.id).toBe(second.id);
  });

  it('links profile with Auth0 data', async () => {
    const repo = makeMockRepo();
    const service = new UserProfileService(repo);
    await service.getOrCreateProfile();
    const linked = await service.linkProfile({
      auth0Id: 'google-oauth2|12345',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: 'https://example.com/avatar.jpg',
    });
    expect(linked.isLinked).toBe(true);
    expect(linked.auth0Id).toBe('google-oauth2|12345');
    expect(linked.email).toBe('user@example.com');
    expect(linked.name).toBe('Test User');
    expect(linked.avatarUrl).toBe('https://example.com/avatar.jpg');
  });

  it('unlinks profile clearing Auth0 data', async () => {
    const repo = makeMockRepo();
    const service = new UserProfileService(repo);
    await service.getOrCreateProfile();
    await service.linkProfile({
      auth0Id: 'google-oauth2|12345',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: null,
    });
    const unlinked = await service.unlinkProfile();
    expect(unlinked.isLinked).toBe(false);
    expect(unlinked.auth0Id).toBeNull();
    expect(unlinked.email).toBeNull();
    expect(unlinked.name).toBeNull();
    expect(unlinked.avatarUrl).toBeNull();
  });

  it('preserves profile entity across link/unlink cycles', async () => {
    const repo = makeMockRepo();
    const service = new UserProfileService(repo);
    const created = await service.getOrCreateProfile();
    await service.linkProfile({
      auth0Id: 'google-oauth2|12345',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: null,
    });
    await service.unlinkProfile();
    const after = await service.getOrCreateProfile();
    expect(after.id).toBe(created.id);
  });
});
