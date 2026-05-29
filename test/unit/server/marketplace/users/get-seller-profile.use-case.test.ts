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
    const seller = { id: 's1', externalIdentity: 'auth0|s1', displayName: 'S' };
    const repo = {
      findById: async (id: string) => (id === 's1' ? seller : null),
    } as any;
    const listingLookup = {
      countPublishedBySeller: async () => 7,
    } as any;
    const useCase = new GetSellerProfileUseCase(noopLogger, repo, listingLookup);
    const result = await useCase.execute('s1');
    expect(result.id).toBe('s1');
    expect(result.listingsCount).toBe(7);
  });

  it('returns seller with zero listingsCount when lookup reports zero', async () => {
    const seller = { id: 's2', externalIdentity: 'auth0|s2', displayName: 'S2' };
    const repo = {
      findById: async () => seller,
    } as any;
    const listingLookup = {
      countPublishedBySeller: async () => 0,
    } as any;
    const useCase = new GetSellerProfileUseCase(noopLogger, repo, listingLookup);
    const result = await useCase.execute('s2');
    expect(result.id).toBe('s2');
    expect(result.listingsCount).toBe(0);
  });

  it('throws NotFoundException when seller not found', async () => {
    const repo = {
      findById: async () => null,
    } as any;
    const listingLookup = {
      countPublishedBySeller: async () => 0,
    } as any;
    const useCase = new GetSellerProfileUseCase(noopLogger, repo, listingLookup);
    await expect(useCase.execute('missing')).rejects.toThrow('Seller not found');
  });
});
