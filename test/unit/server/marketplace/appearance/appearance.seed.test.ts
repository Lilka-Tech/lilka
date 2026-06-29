import { describe, expect, it, mock } from 'bun:test';
import { SEED_ICON_TARGET_COUNT, SEED_THEME_TARGET_COUNT } from '@/server/shared/marketplace/marketplace-seed.constants';
import { AppearanceSeed } from '@/server/api/appearance/outbound/seed/appearance.seed';

function createLogger() {
  return { info: mock(() => {}), warn: mock(() => {}) } as any;
}

function createTheme(id: number) {
  return { marketplaceId: `theme-${id}`, name: `Theme ${id}`, status: 'published' };
}

function createIcon(id: number) {
  return { marketplaceId: `icon-${id}`, name: `Icon ${id}`, status: 'published' };
}

describe('AppearanceSeed', () => {
  it('skips external seeding when themes and icons already meet the minimum', async () => {
    const source = {
      listThemes: mock(async () => [{ ref: 'new-theme', name: 'New Theme' }]),
      listIcons: mock(async () => [{ ref: 'new-icon', name: 'New Icon' }]),
    };
    const repository = {
      listThemes: mock(async () => Array.from({ length: SEED_THEME_TARGET_COUNT }, (_, index) => createTheme(index + 1))),
      listIcons: mock(async () => Array.from({ length: SEED_ICON_TARGET_COUNT }, (_, index) => createIcon(index + 1))),
      findThemeByMarketplaceId: mock(async () => null),
      saveTheme: mock(async () => ({})),
      findIconByMarketplaceId: mock(async () => null),
      saveIcon: mock(async () => ({})),
    };
    const seed = new AppearanceSeed(createLogger(), source as any, repository as any);

    await (seed as any).seed();

    expect(source.listThemes).not.toHaveBeenCalled();
    expect(source.listIcons).not.toHaveBeenCalled();
    expect(repository.saveTheme).not.toHaveBeenCalled();
    expect(repository.saveIcon).not.toHaveBeenCalled();
  });

  it('seeds only icons when themes already meet the minimum', async () => {
    const source = {
      listThemes: mock(async () => []),
      listIcons: mock(async () => [
        {
          ref: 'icon-pack',
          name: 'Icon Pack',
          description: null,
          definition: {},
          assets: {},
          fallback: null,
        },
      ]),
    };
    const repository = {
      listThemes: mock(async () => Array.from({ length: SEED_THEME_TARGET_COUNT }, (_, index) => createTheme(index + 1))),
      listIcons: mock(async () => []),
      findThemeByMarketplaceId: mock(async () => null),
      saveTheme: mock(async () => ({})),
      findIconByMarketplaceId: mock(async () => null),
      saveIcon: mock(async () => ({})),
    };
    const seed = new AppearanceSeed(createLogger(), source as any, repository as any);

    await (seed as any).seed();

    expect(source.listThemes).not.toHaveBeenCalled();
    expect(source.listIcons).toHaveBeenCalled();
    expect(repository.saveTheme).not.toHaveBeenCalled();
    expect(repository.saveIcon).toHaveBeenCalled();
  });
});
