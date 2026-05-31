import { describe, expect, it } from 'bun:test';
import { ActivateAppearanceThemeUseCase } from '@/server/lilka/appearance-themes/domain/use-cases/activate-appearance-theme.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const themeId = '00000000-0000-0000-0000-000000000201' as UUID;

describe('ActivateAppearanceThemeUseCase', () => {
  it('activates the requested theme through the repository transaction helper', async () => {
    let activatedId: UUID | null = null;
    const useCase = new ActivateAppearanceThemeUseCase(
      {
        activateAppearanceTheme: async (id: UUID) => {
          activatedId = id;
          return { id, name: 'Ocean', isActive: true };
        },
      } as any,
      { info: () => {} } as any,
    );

    const result = await useCase.execute(themeId);

    expect(activatedId).toBe(themeId);
    expect(result.id).toBe(themeId);
    expect(result.isActive).toBe(true);
  });
});
