import { describe, expect, it } from 'bun:test';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/link-user-profile.use-case';
import { UnlinkUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/unlink-user-profile.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function makeLogger() {
  return createPinoLoggerMock() as any;
}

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
  } as any;
}

describe('UnlinkUserProfileUseCase', () => {
  it('unlinks profile clearing Auth0 data', async () => {
    const repo = makeMockRepo();
    const getOrCreate = new GetOrCreateUserProfileUseCase(makeLogger(), repo);
    const link = new LinkUserProfileUseCase(makeLogger(), repo, getOrCreate);
    const unlink = new UnlinkUserProfileUseCase(makeLogger(), repo, getOrCreate);

    await link.execute({
      auth0Id: 'google-oauth2|12345',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: null,
    });
    const unlinked = await unlink.execute();
    expect(unlinked.isLinked).toBe(false);
    expect(unlinked.auth0Id).toBeNull();
    expect(unlinked.email).toBeNull();
    expect(unlinked.name).toBeNull();
    expect(unlinked.avatarUrl).toBeNull();
  });

  it('preserves profile entity across link/unlink cycles', async () => {
    const repo = makeMockRepo();
    const getOrCreate = new GetOrCreateUserProfileUseCase(makeLogger(), repo);
    const link = new LinkUserProfileUseCase(makeLogger(), repo, getOrCreate);
    const unlink = new UnlinkUserProfileUseCase(makeLogger(), repo, getOrCreate);

    const created = await getOrCreate.execute();
    await link.execute({
      auth0Id: 'google-oauth2|12345',
      email: 'user@example.com',
      name: 'Test User',
      avatarUrl: null,
    });
    await unlink.execute();
    const after = await getOrCreate.execute();
    expect(after.id).toBe(created.id);
  });
});
