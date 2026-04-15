import { describe, expect, it } from 'bun:test';
import { GetSellerProfileUseCase } from '@server/marketplace/users/domain/use-cases/get-seller-profile.use-case';

const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as any;

describe('GetSellerProfileUseCase', () => {
  it('returns seller with listingsCount by id', async () => {
    const seller = { id: 's1', auth0Id: 'auth0|s1', displayName: 'S' };
    const repo = {
      findById: async (id: string) => (id === 's1' ? seller : null),
      findByAuth0Id: async () => null,
      countPublishedListingsBySeller: async () => 7,
    } as any;
    const useCase = new GetSellerProfileUseCase(noopLogger, repo);
    const result = await useCase.execute('s1');
    expect(result.id).toBe('s1');
    expect(result.listingsCount).toBe(7);
  });

  it('falls back to findByAuth0Id when findById returns null', async () => {
    const seller = { id: 's1', auth0Id: 'auth0|s1', displayName: 'S' };
    const repo = {
      findById: async () => null,
      findByAuth0Id: async (auth0Id: string) => (auth0Id === 'auth0|s1' ? seller : null),
      countPublishedListingsBySeller: async () => 2,
    } as any;
    const useCase = new GetSellerProfileUseCase(noopLogger, repo);
    const result = await useCase.execute('auth0|s1');
    expect(result.id).toBe('s1');
    expect(result.listingsCount).toBe(2);
  });

  it('throws NotFoundException when seller not found', async () => {
    const repo = {
      findById: async () => null,
      findByAuth0Id: async () => null,
      countPublishedListingsBySeller: async () => 0,
    } as any;
    const useCase = new GetSellerProfileUseCase(noopLogger, repo);
    await expect(useCase.execute('missing')).rejects.toThrow('Seller not found');
  });
});
