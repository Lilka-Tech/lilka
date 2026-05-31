import { describe, expect, it } from 'bun:test';
import { buildAppearanceIconsModel } from '@/client/lilka/features/console/views/AppearanceView/useAppearanceIcons';
import { buildAppearanceThemesModel } from '@/client/lilka/features/console/views/AppearanceView/useAppearanceThemes';

describe('AppearanceView hook models', () => {
  it('builds the deterministic theme model consumed by useAppearanceThemes', () => {
    const model = buildAppearanceThemesModel([
      {
        id: 'theme-2',
        name: 'Z Theme',
        marketplaceId: 'listing',
        tokens: {},
      },
      {
        id: 'theme-1',
        name: 'A Theme',
        isActive: true,
        tokens: {},
      },
    ]);

    expect(model.activeThemeId).toBe('theme-1');
    expect(model.localThemes).toHaveLength(2);
    expect(model.availableThemes.map((theme) => theme.id)).toEqual(['theme-1', 'theme-2']);
  });

  it('prefers the active theme query id over stale isActive flags in the theme list', () => {
    const model = buildAppearanceThemesModel(
      [
        { id: 'theme-1', name: 'A Theme', isActive: true, tokens: {} },
        { id: 'theme-2', name: 'B Theme', isActive: false, tokens: {} },
        { id: 'theme-6', name: 'F Theme', isActive: false, tokens: {} },
      ],
      'theme-6',
    );

    expect(model.activeThemeId).toBe('theme-6');
  });

  it('builds the deterministic icon model consumed by useAppearanceIcons', () => {
    const model = buildAppearanceIconsModel([
      {
        id: 'icons-2',
        name: 'Z Icons',
        marketplaceId: 'listing',
        assets: {},
      },
      {
        id: 'icons-1',
        name: 'A Icons',
        isActive: true,
        assets: { file: 'data:image/svg+xml;base64,a' },
      },
    ]);

    expect(model.activeIconThemeId).toBe('icons-1');
    expect(model.localIconThemes).toHaveLength(2);
    expect(model.availableIconThemes.map((theme) => theme.id)).toEqual(['icons-1', 'icons-2']);
    expect(model.availableIconThemes[0].capabilities?.svg).toBe(true);
  });

  it('prefers the active icon theme query id over stale isActive flags in the icon list', () => {
    const model = buildAppearanceIconsModel(
      [
        { id: 'icons-1', name: 'A Icons', isActive: true, assets: {} },
        { id: 'icons-6', name: 'F Icons', isActive: false, assets: {} },
      ],
      'icons-6',
    );

    expect(model.activeIconThemeId).toBe('icons-6');
  });
});
