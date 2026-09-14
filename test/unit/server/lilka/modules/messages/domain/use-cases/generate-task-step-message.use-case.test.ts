import { describe, expect, it } from 'bun:test';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';

describe('GenerateTaskStepMessageUseCase', () => {
  it('skips memory context when project.injectMemoryContext is false', async () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as GenerateTaskStepMessageUseCase & {
      projects: { findOne: () => Promise<{ injectMemoryContext: boolean } | null> };
    };
    useCase.projects = {
      findOne: async () => ({ injectMemoryContext: false }),
    };

    expect(await (useCase as any).shouldInjectMemoryContext('project-1')).toBe(false);
  });

  it('defaults to injecting memory when project setting is missing', async () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as GenerateTaskStepMessageUseCase & {
      projects: { findOne: () => Promise<{ injectMemoryContext: boolean } | null> };
    };
    useCase.projects = {
      findOne: async () => null,
    };

    expect(await (useCase as any).shouldInjectMemoryContext('project-1')).toBe(true);
  });
});
