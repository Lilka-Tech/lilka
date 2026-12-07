import { describe, expect, it, mock } from 'bun:test';
import { BrowseAppearanceCatalogUseCase } from '@/server/marketplace/appearance/domain/use-cases/browse-appearance-catalog.use-case';

describe('BrowseAppearanceCatalogUseCase', () => {
  it('returns only commercial appearance listings persisted by the API', async () => {
    const listThemes = mock(async () => [
      {
        id: 'theme-db-id',
        marketplaceId: 'paid-theme',
        name: 'Paid Theme',
        description: 'Commercial theme',
        publisherId: 'seller',
        price: 500,
        currency: 'USD',
        status: 'published',
        tags: ['paid'],
        downloadCount: 2,
        publishedAt: new Date('2026-08-29T00:00:00.000Z'),
      },
    ]);
    const useCase = new BrowseAppearanceCatalogUseCase({ info: () => {} } as never, { listThemes, listIcons: async () => [] } as never);
    const result = await useCase.browseThemes('paid', 10);
    expect(listThemes).toHaveBeenCalledWith('paid', 10);
    expect(result).toHaveLength(1);
    expect(result[0]?.marketplaceId).toBe('paid-theme');
  });
});
