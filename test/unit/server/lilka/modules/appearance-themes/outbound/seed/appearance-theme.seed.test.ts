import { describe, expect, it } from 'bun:test';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { AppearanceThemeSeed } from '@/server/lilka/appearance-themes/outbound/seed/appearance-theme.seed';
import { DefaultAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/default-appearance-theme.data';
import { SolarizedAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-dark-appearance-theme.data';
import { LilkaLightAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-light-appearance-theme.data';
import { LilkaMediumLightAppearanceThemeData } from '@/server/lilka/appearance-themes/outbound/seed/lilka-medium-light-appearance-theme.data';
import type { UUID } from '@/server/shared/types/uuid';

describe('AppearanceThemeSeed', () => {
  it('seeds dark, Solarized, light, and medium-light themes while keeping the default active', async () => {
    const themes: Array<Partial<AppearanceThemeEntity> & { id: UUID; name: string; isActive: boolean }> = [];
    const repository = {
      findAppearanceThemeByName: async (name: string) => themes.find((theme) => theme.name === name) ?? null,
      createAppearanceTheme: async (theme: Partial<AppearanceThemeEntity>) => {
        const created = {
          ...theme,
          id: `00000000-0000-0000-0000-00000000000${themes.length + 1}` as UUID,
          name: theme.name ?? '',
          isActive: theme.isActive ?? false,
        };
        themes.push(created);
        return created;
      },
      updateAppearanceTheme: async (id: UUID, patch: Partial<AppearanceThemeEntity>) => {
        const theme = themes.find((entry) => entry.id === id);
        if (!theme) throw new Error(`Unknown theme ${id}`);
        Object.assign(theme, patch);
        return theme;
      },
      listAppearanceThemes: async () => themes,
      deactivateAllAppearanceThemes: async () => {
        for (const theme of themes) theme.isActive = false;
      },
      deleteAppearanceTheme: async (id: UUID) => {
        const index = themes.findIndex((theme) => theme.id === id);
        return themes.splice(index, 1)[0];
      },
      activateAppearanceTheme: async (id: UUID) => {
        for (const theme of themes) theme.isActive = theme.id === id;
        return themes.find((theme) => theme.id === id);
      },
    };
    const seed = new AppearanceThemeSeed(
      repository as never,
      new DefaultAppearanceThemeData(),
      new SolarizedAppearanceThemeData(),
      new LilkaLightAppearanceThemeData(),
      new LilkaMediumLightAppearanceThemeData(),
    );

    await seed.onApplicationBootstrap();

    expect(themes.map((theme) => theme.name)).toEqual([
      AppearanceThemeEntity.DEFAULT_NAME,
      AppearanceThemeEntity.SOLARIZED_NAME,
      AppearanceThemeEntity.LIGHT_NAME,
      AppearanceThemeEntity.MEDIUM_LIGHT_NAME,
    ]);
    expect(themes.find((theme) => theme.name === AppearanceThemeEntity.DEFAULT_NAME)?.isActive).toBe(true);
  });
});
