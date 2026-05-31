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

  it('combines local catalog matches with live search when the local query result is partial', async () => {
    const saved: any[] = [];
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
        saveTheme: async (payload: any) => {
          const entity = { id: 'theme-2', downloadCount: 0, tags: [], ...payload };
          saved.push(entity);
          return entity;
        },
      } as any,
      {
        listThemes: async () => [
          {
            ref: 'openvsx:dracula-theme.theme-dracula-at-night',
            name: 'Dracula at Night',
            description: 'Another dracula theme',
            tokens: { '--lk-catalog-pending': '1' },
            editor: null,
            preview: null,
          },
        ],
        listIcons: async () => [],
        resolveTheme: async () => null,
        resolveIcon: async () => null,
      } as any,
    );

    const listings = await useCase.browseThemes('dracula', 2);

    expect(saved).toHaveLength(1);
    expect(listings.map((listing) => listing.name)).toEqual(['Dracula', 'Dracula at Night']);
  });

  it('queries live theme providers even when the local catalog satisfies the limit', async () => {
    let liveQueries = 0;
    const saved: any[] = [];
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
        saveTheme: async (payload: any) => {
          const entity = { id: 'theme-2', downloadCount: 0, tags: [], ...payload };
          saved.push(entity);
          return entity;
        },
      } as any,
      {
        listThemes: async () => {
          liveQueries++;
          return [
            {
              ref: 'openvsx:dracula-theme.theme-dracula-at-night',
              name: 'Dracula at Night',
              description: 'Another dracula theme',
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

    const listings = await useCase.browseThemes('dracula', 1);

    expect(liveQueries).toBe(1);
    expect(saved).toHaveLength(1);
    expect(listings.map((listing) => listing.name)).toEqual(['Dracula']);
  });
});
