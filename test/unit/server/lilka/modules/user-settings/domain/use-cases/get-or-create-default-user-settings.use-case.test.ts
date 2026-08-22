import { describe, expect, it } from 'bun:test';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';

describe('GetOrCreateDefaultUserSettingsUseCase', () => {
  it('creates a default draft when none exists', async () => {
    let saved: any = null;
    const repoMock = {
      findFirstWithPreferences: async () => null,
      createSettingsDraft: (data: any) => ({ ...data, id: 'draft' }),
      saveSettings: async (entity: any) => {
        saved = { ...entity, id: 's-new' };
        return saved;
      },
    };
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };

    const useCase = new GetOrCreateDefaultUserSettingsUseCase(loggerMock as any, repoMock as any);
    const result = await useCase.execute();

    expect(result.id).toBe('s-new');
    expect(saved).not.toBeNull();
  });

  it('returns existing settings when present', async () => {
    const existing = {
      id: 's-1',
      defaultTemperature: 0.7,
      defaultTimeout: 120000,
      chatTitleEnabled: true,
      chatTitleTriggerMessage: 1,
      taskTitleEnabled: true,
      taskTitleTriggerMessage: 1,
    };
    const repoMock = {
      findFirstWithPreferences: async () => existing,
      saveSettings: async (entity: any) => entity,
    };
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };

    const useCase = new GetOrCreateDefaultUserSettingsUseCase(loggerMock as any, repoMock as any);
    const result = await useCase.execute();

    expect(result).toBe(existing as any);
  });
});
