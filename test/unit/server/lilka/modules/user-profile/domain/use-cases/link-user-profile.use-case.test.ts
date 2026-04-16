import { describe, expect, it } from 'bun:test';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { LinkUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/link-user-profile.use-case';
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

describe('LinkUserProfileUseCase', () => {
  it('links profile with Auth0 data', async () => {
    const repo = makeMockRepo();
    const getOrCreate = new GetOrCreateUserProfileUseCase(makeLogger(), repo);
    const useCase = new LinkUserProfileUseCase(makeLogger(), repo, getOrCreate);
    const linked = await useCase.execute({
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
});
