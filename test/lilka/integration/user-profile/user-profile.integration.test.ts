import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { UserProfileService } from '@/server/modules/lilka/user-profile/domain/services/user-profile.service';
import { createTestApp, modules } from '../setup';

let app: INestApplication;
let service: UserProfileService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules['user-profile']]));
  service = app.get(UserProfileService);
});

afterAll(async () => {
  await app.close();
});

describe('UserProfile integration', () => {
  it('creates profile on first access', async () => {
    const profile = await service.getOrCreateProfile();
    expect(profile.id).toBeDefined();
    expect(profile.isLinked).toBe(false);
    expect(profile.auth0Id).toBeNull();
  });

  it('returns same profile on subsequent access', async () => {
    const first = await service.getOrCreateProfile();
    const second = await service.getOrCreateProfile();
    expect(first.id).toBe(second.id);
  });

  it('links profile with Auth0 data', async () => {
    const linked = await service.linkProfile({
      auth0Id: 'google-oauth2|integration-test',
      email: 'integration@test.com',
      name: 'Integration User',
      avatarUrl: 'https://example.com/avatar.jpg',
    });
    expect(linked.isLinked).toBe(true);
    expect(linked.auth0Id).toBe('google-oauth2|integration-test');
    expect(linked.email).toBe('integration@test.com');
  });

  it('queries linked profile', async () => {
    const profile = await service.getOrCreateProfile();
    expect(profile.isLinked).toBe(true);
    expect(profile.name).toBe('Integration User');
  });

  it('unlinks profile', async () => {
    const unlinked = await service.unlinkProfile();
    expect(unlinked.isLinked).toBe(false);
    expect(unlinked.auth0Id).toBeNull();
    expect(unlinked.email).toBeNull();
    expect(unlinked.name).toBeNull();
    expect(unlinked.avatarUrl).toBeNull();
  });

  it('preserves profile ID after unlink', async () => {
    const profile = await service.getOrCreateProfile();
    expect(profile.isLinked).toBe(false);
    expect(profile.id).toBeDefined();
  });
});
