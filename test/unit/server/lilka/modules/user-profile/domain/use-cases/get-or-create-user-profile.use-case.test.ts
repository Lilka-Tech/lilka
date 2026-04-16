import { describe, expect, it } from 'bun:test';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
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
    _getStored: () => stored,
  } as any;
}

describe('GetOrCreateUserProfileUseCase', () => {
  it('creates a new profile on first execute call', async () => {
    const repo = makeMockRepo();
    const useCase = new GetOrCreateUserProfileUseCase(makeLogger(), repo);
    const profile = await useCase.execute();
    expect(profile.id).toBe('profile-1');
    expect(profile.isLinked).toBe(false);
    expect(profile.auth0Id).toBeNull();
    expect(profile.email).toBe('');
    expect(profile.name).toBe('');
    expect(profile.avatarUrl).toBe('');
  });

  it('returns existing profile on subsequent execute calls', async () => {
    const repo = makeMockRepo();
    const useCase = new GetOrCreateUserProfileUseCase(makeLogger(), repo);
    const first = await useCase.execute();
    const second = await useCase.execute();
    expect(first.id).toBe(second.id);
  });
});
