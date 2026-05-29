import { describe, expect, it } from 'bun:test';
import { UpdateMarketplaceUserProfileUseCase } from '@server/marketplace/users/domain/use-cases/update-marketplace-user-profile.use-case';

const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as any;

describe('UpdateMarketplaceUserProfileUseCase', () => {
  it('updates only provided fields', async () => {
    const user = {
      id: 'u1',
      externalIdentity: 'auth0|1',
      displayName: 'Old',
      bio: 'old bio',
      avatarUrl: 'old-avatar',
    };
    const repo = {
      findByExternalIdentity: async () => user,
      save: async (e: any) => e,
    } as any;
    const useCase = new UpdateMarketplaceUserProfileUseCase(noopLogger, repo);
    const result = await useCase.execute('auth0|1', { displayName: 'New' });
    expect(result.displayName).toBe('New');
    expect(result.bio).toBe('old bio');
    expect(result.avatarUrl).toBe('old-avatar');
  });

  it('updates bio and avatarUrl when provided', async () => {
    const user = {
      id: 'u1',
      externalIdentity: 'auth0|1',
      displayName: 'Old',
      bio: 'old',
      avatarUrl: 'old',
    };
    const repo = {
      findByExternalIdentity: async () => user,
      save: async (e: any) => e,
    } as any;
    const useCase = new UpdateMarketplaceUserProfileUseCase(noopLogger, repo);
    const result = await useCase.execute('auth0|1', { bio: 'new bio', avatarUrl: 'new-avatar' });
    expect(result.bio).toBe('new bio');
    expect(result.avatarUrl).toBe('new-avatar');
    expect(result.displayName).toBe('Old');
  });

  it('throws NotFoundException when user does not exist', async () => {
    const repo = {
      findByExternalIdentity: async () => null,
      save: async (e: any) => e,
    } as any;
    const useCase = new UpdateMarketplaceUserProfileUseCase(noopLogger, repo);
    await expect(useCase.execute('auth0|x', { displayName: 'X' })).rejects.toThrow('User not found');
  });
});
