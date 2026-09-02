import { describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import {
  DeleteAppearanceBackgroundUseCase,
  SaveAppearanceBackgroundUseCase,
} from '@/server/lilka/appearance-backgrounds/domain/use-cases/appearance-background.use-cases';
import type { AppearanceBackgroundDefinition } from '@/server/shared/schemas/appearance-schemas';
import type { UUID } from '@/server/shared/types/uuid';

const id = '00000000-0000-0000-0000-000000000201' as UUID;
const definition: AppearanceBackgroundDefinition = {
  manifestVersion: '1.0',
  effect: 'dots',
  kind: 'static',
  renderer: 'css',
  colors: ['#fff'],
  opacity: 0.2,
  scale: 20,
  intensity: 0.5,
  speed: 0.5,
  reactive: false,
};

describe('appearance background use cases', () => {
  it('creates custom backgrounds inactive and without marketplace ownership', async () => {
    let payload: Record<string, unknown> | null = null;
    const useCase = new SaveAppearanceBackgroundUseCase({
      create: async (input: Record<string, unknown>) => {
        payload = input;
        return { ...input, id };
      },
    } as any);

    const result = await useCase.execute({ name: ' Custom ', description: ' Local ', definition });

    expect(result.id).toBe(id);
    expect(payload).toEqual({ name: 'Custom', description: 'Local', definition, preview: null, marketplaceId: null, isBuiltin: false, isActive: false });
  });

  it('does not allow editing builtin backgrounds', async () => {
    const useCase = new SaveAppearanceBackgroundUseCase({ findById: async () => ({ id, isBuiltin: true }) } as any);
    expect(useCase.execute({ id, name: 'Builtin', definition })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not allow deleting builtin or active backgrounds', async () => {
    const builtin = new DeleteAppearanceBackgroundUseCase({ findById: async () => ({ id, isBuiltin: true, isActive: false }) } as any);
    const active = new DeleteAppearanceBackgroundUseCase({ findById: async () => ({ id, isBuiltin: false, isActive: true }) } as any);
    expect(builtin.execute(id)).rejects.toBeInstanceOf(BadRequestException);
    expect(active.execute(id)).rejects.toBeInstanceOf(BadRequestException);
  });
});
