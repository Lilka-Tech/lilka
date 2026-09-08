import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '@/server/lilka/appearance-themes/domain/repositories/appearance-theme.repository';
import { SaveAppearanceThemeUseCase } from '@/server/lilka/appearance-themes/domain/use-cases/save-appearance-theme.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const themeId = '00000000-0000-0000-0000-000000000101' as UUID;

const input = {
  name: 'Custom Theme',
  description: 'Local editor theme',
  tokens: {
    '--lk-bg': '#101010',
    '--lk-panel': '#202020',
    '--lk-fg': '#f0f0f0',
  },
  background: {
    type: 'color',
    value: '#101010',
    texture: { type: 'grid', opacity: 0.2, color: '#f0f0f0' },
  },
  ui: {
    highlight: {
      selection: '#303030',
    },
  },
  editor: {
    colors: {
      'editor.selectionBackground': '#303030',
    },
  },
  preview: {
    background: '#101010',
    foreground: '#f0f0f0',
    accent: '#55aaff',
  },
};

describe('SaveAppearanceThemeUseCase', () => {
  it('creates a local appearance theme with persisted background, ui, and editor metadata', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [AppearanceThemeEntity], synchronize: true }).initialize();
    try {
      const repository = new AppearanceThemeRepository(db.getRepository(AppearanceThemeEntity), db, { info() {} } as never);
      const result = await new SaveAppearanceThemeUseCase(repository, { info() {} } as never).execute(input);
      expect(await repository.findAppearanceThemeById(result.id)).toMatchObject({ ...input, marketplaceId: null, isActive: false });
    } finally {
      await db.destroy();
    }
  });
  it('updates an existing local appearance theme without changing activation or identity', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [AppearanceThemeEntity], synchronize: true }).initialize();
    try {
      const repository = new AppearanceThemeRepository(db.getRepository(AppearanceThemeEntity), db, { info() {} } as never);
      await repository.createAppearanceTheme({ ...input, id: themeId, isActive: true });
      const result = await new SaveAppearanceThemeUseCase(repository, { info() {} } as never).execute({ ...input, id: themeId, name: 'Renamed' });
      expect(result.id).toBe(themeId);
      expect(await repository.findAppearanceThemeById(themeId)).toMatchObject({ ...input, name: 'Renamed', isActive: true });
    } finally {
      await db.destroy();
    }
  });
});
