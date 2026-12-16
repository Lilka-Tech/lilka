import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AppearanceThemeEntity } from '@/server/lilka/themes/domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '@/server/lilka/themes/domain/repositories/appearance-theme.repository';
import { AppearanceThemeSeed } from '@/server/lilka/themes/outbound/seed/appearance-theme.seed';
import { DefaultAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/default-appearance-theme.data';
import { LilkaDarkAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/lilka-dark-theme.data';

const silentLogger = { info() {}, warn() {}, error() {} } as never;

describe('AppearanceThemeSeed', () => {
  it('seeds only Lilka Default and Lilka Dark and removes retired built-in themes while preserving marketplace themes', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [AppearanceThemeEntity],
      synchronize: true,
    }).initialize();
    try {
      const repository = new AppearanceThemeRepository(db.getRepository(AppearanceThemeEntity), db, silentLogger);
      await repository.createAppearanceTheme({
        marketplaceId: null,
        name: 'Solarized',
        tokens: { '--lk-bg': '#000000' },
        isActive: true,
      });
      await repository.createAppearanceTheme({
        marketplaceId: null,
        name: 'Claude Code Dark',
        tokens: { '--lk-bg': '#222222' },
        isActive: false,
      });
      await repository.createAppearanceTheme({
        marketplaceId: 'marketplace-solarized',
        name: 'Solarized',
        tokens: { '--lk-bg': '#111111' },
        isActive: false,
      });
      await repository.createAppearanceTheme({
        marketplaceId: null,
        name: 'User Custom Theme',
        tokens: { '--lk-bg': '#333333' },
        isActive: false,
      });

      const seed = new AppearanceThemeSeed(repository, new DefaultAppearanceThemeData(), new LilkaDarkAppearanceThemeData());
      await seed.runPostListenBootstrap();

      const themes = await repository.listAppearanceThemes();
      const names = themes.map((theme) => `${theme.name}:${theme.marketplaceId ?? 'local'}`).sort();
      expect(names).toEqual(['Lilka Dark:local', 'Lilka Default:local', 'Solarized:marketplace-solarized', 'User Custom Theme:local']);

      const active = await repository.findActiveAppearanceTheme();
      expect(active.name).toBe(AppearanceThemeEntity.DEFAULT_NAME);
    } finally {
      await db.destroy();
    }
  });
});
