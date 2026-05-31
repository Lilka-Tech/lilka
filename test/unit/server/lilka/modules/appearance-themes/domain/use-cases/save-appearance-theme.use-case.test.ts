import { describe, expect, it } from 'bun:test';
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
  it('creates a local appearance theme with background, ui, and editor metadata', async () => {
    let createdPayload: Record<string, unknown> | null = null;
    const useCase = new SaveAppearanceThemeUseCase(
      {
        createAppearanceTheme: async (payload: Record<string, unknown>) => {
          createdPayload = payload;
          return { ...payload, id: themeId };
        },
      } as any,
      { info: () => {} } as any,
    );

    const result = await useCase.execute(input);

    expect(result.id).toBe(themeId);
    expect(Boolean(createdPayload)).toBe(true);
    expect(createdPayload as unknown as Record<string, unknown>).toEqual({
      ...input,
      marketplaceId: null,
      isActive: false,
    });
  });

  it('updates an existing local appearance theme without changing activation', async () => {
    let updateId: UUID | null = null;
    let updatePayload: Record<string, unknown> | null = null;
    const useCase = new SaveAppearanceThemeUseCase(
      {
        updateAppearanceTheme: async (id: UUID, payload: Record<string, unknown>) => {
          updateId = id;
          updatePayload = payload;
          return { ...payload, id, isActive: true };
        },
      } as any,
      { info: () => {} } as any,
    );

    const result = await useCase.execute({ ...input, id: themeId });

    expect(updateId === themeId).toBe(true);
    expect(Boolean(updatePayload)).toBe(true);
    expect(updatePayload as unknown as Record<string, unknown>).toEqual({
      ...input,
    });
    expect(result.isActive).toBe(true);
  });
});
