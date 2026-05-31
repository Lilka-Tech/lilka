import { describe, expect, it } from 'bun:test';
import { BrowseAppearanceCatalogUseCase } from '@/server/api/appearance/domain/use-cases/browse-appearance-catalog.use-case';

describe('BrowseAppearanceCatalogUseCase', () => {
  it('falls back to live theme search when the local catalog is empty', async () => {
    const saved: any[] = [];
    const useCase = new BrowseAppearanceCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      {
        listThemes: async () => [],
        findThemeByMarketplaceId: async () => null,
        saveTheme: async (payload: any) => {
          const entity = { id: 'theme-1', downloadCount: 0, tags: [], ...payload };
          saved.push(entity);
          return entity;
        },
      } as any,
      {
        listThemes: async (query: string) => {
          expect(query).toBe('One Dark Pro');
          return [
            {
              ref: 'openvsx:zhuangtongfa.theme-one-dark-pro',
              name: 'One Dark Pro',
              description: 'Dark theme',
              tokens: { '--lk-catalog-pending': '1' },
              editor: null,
              preview: null,
            },
          ];
        },
        listIcons: async () => [],
        resolveTheme: async () => null,
        resolveIcon: async () => null,
      } as any,
    );

    const listings = await useCase.browseThemes('', 5);

    expect(saved).toHaveLength(1);
    expect(listings).toHaveLength(1);
    expect(listings[0]?.name).toBe('One Dark Pro');
    expect(listings[0]?.marketplaceId).toBe('openvsx:zhuangtongfa.theme-one-dark-pro');
  });

  it('returns local catalog matches without calling live search when the query already matched', async () => {
    const useCase = new BrowseAppearanceCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      {
        listThemes: async () => [
          {
            id: 'local-1',
            marketplaceId: 'openvsx:dracula-theme.dracula',
            name: 'Dracula',
            description: 'Dark theme',
            publisherId: 'openvsx',
            price: 0,
            currency: 'USD',
            status: 'published',
            tags: [],
            downloadCount: 2,
            publishedAt: new Date(),
          },
        ],
        findThemeByMarketplaceId: async () => null,
        saveTheme: async () => {
          throw new Error('should not persist when local catalog already satisfies the limit');
        },
      } as any,
      {
        listThemes: async () => {
          throw new Error('should not query live source when local catalog is full');
        },
        listIcons: async () => [],
        resolveTheme: async () => null,
        resolveIcon: async () => null,
      } as any,
    );

    const listings = await useCase.browseThemes('dracula', 1);

    expect(listings).toHaveLength(1);
    expect(listings[0]?.name).toBe('Dracula');
  });
});
