import { beforeEach, describe, expect, it } from 'bun:test';
import { DEMO_SELLER } from '@/server/shared/seed/fixtures/users.fixture';
import { UserSeeder } from '@/server/shared/seed/seeders/user.seeder';

type LinkedProfile = {
  id: string;
  auth0Id: string | null;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
  isLinked: boolean;
};

class FakeGetOrCreateUserProfile {
  profile: LinkedProfile = {
    id: 'singleton-profile-id',
    auth0Id: null,
    email: null,
    name: null,
    avatarUrl: null,
    isLinked: false,
  };
  async execute(): Promise<LinkedProfile> {
    return this.profile;
  }
}

class FakeLinkUserProfile {
  calls: Array<{ auth0Id: string; email: string; name: string; avatarUrl: string | null }> = [];
  constructor(private readonly getter: FakeGetOrCreateUserProfile) {}
  async execute(data: { auth0Id: string; email: string; name: string; avatarUrl: string | null }) {
    this.calls.push(data);
    this.getter.profile = {
      ...this.getter.profile,
      ...data,
      isLinked: true,
    };
    return this.getter.profile;
  }
}

describe('UserSeeder', () => {
  let getOrCreate: FakeGetOrCreateUserProfile;
  let link: FakeLinkUserProfile;
  let seeder: UserSeeder;

  beforeEach(() => {
    getOrCreate = new FakeGetOrCreateUserProfile();
    link = new FakeLinkUserProfile(getOrCreate);
    seeder = new UserSeeder(getOrCreate as any, link as any);
  });

  it('has scope "users"', () => {
    expect(seeder.scope).toBe('users');
  });

  it('links singleton profile with demo-seller fixture when profile is not linked', async () => {
    await seeder.run();

    expect(link.calls).toHaveLength(1);
    expect(link.calls[0]).toEqual({
      auth0Id: DEMO_SELLER.auth0Id,
      email: DEMO_SELLER.email,
      name: DEMO_SELLER.name,
      avatarUrl: DEMO_SELLER.avatarUrl,
    });
  });

  it('is idempotent — skips link when profile is already linked with fixture email', async () => {
    getOrCreate.profile = {
      id: 'singleton-profile-id',
      auth0Id: DEMO_SELLER.auth0Id,
      email: DEMO_SELLER.email,
      name: DEMO_SELLER.name,
      avatarUrl: DEMO_SELLER.avatarUrl,
      isLinked: true,
    };

    await seeder.run();

    expect(link.calls).toHaveLength(0);
  });

  it('relinks if profile is linked to a different email', async () => {
    getOrCreate.profile = {
      id: 'singleton-profile-id',
      auth0Id: 'other-auth0',
      email: 'other@example.com',
      name: 'Other',
      avatarUrl: null,
      isLinked: true,
    };

    await seeder.run();

    expect(link.calls).toHaveLength(1);
    expect(link.calls[0].email).toBe(DEMO_SELLER.email);
  });

  it('clear() is a safe no-op', async () => {
    await expect(seeder.clear()).resolves.toBeUndefined();
  });
});
