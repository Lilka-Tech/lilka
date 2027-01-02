import { describe, expect, it } from 'bun:test';
import { getMetadataArgsStorage } from 'typeorm';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';

describe('GetOrCreateDefaultUserSettingsUseCase', () => {
  it('creates a default draft with 300_000ms defaultTimeout when none exists', async () => {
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
    expect(result.defaultTimeout).toBe(300_000);
    expect(saved).not.toBeNull();
  });

  it('defines 300_000ms as the entity column default for defaultTimeout', () => {
    const col = getMetadataArgsStorage().columns.find((column) => column.target === UserSettingsEntity && column.propertyName === 'defaultTimeout');
    expect(col?.options.default).toBe(300_000);
  });

  it('defines defaultTemperature as nullable with no implicit 0.7 column default', () => {
    const col = getMetadataArgsStorage().columns.find((column) => column.target === UserSettingsEntity && column.propertyName === 'defaultTemperature');
    expect(col?.options.nullable).toBe(true);
    expect(col?.options.default).toBeUndefined();
  });

  it('preserves existing 600_000ms defaultTimeout instead of downgrading it to 120_000ms', async () => {
    let savedCount = 0;
    const existing = {
      id: 's-1',
      defaultTemperature: 0.7,
      defaultTimeout: 600_000,
      chatTitleEnabled: true,
      chatTitleTriggerMessage: 1,
      taskTitleEnabled: true,
      taskTitleTriggerMessage: 1,
      resumeInterruptedTasks: true,
      contextWindowCapTokens: null,
      transcriptionModelId: null,
      transcriptionLanguage: null,
      embeddingModelId: null,
      localDisplayName: null,
      activeAccountName: null,
      interfaceLanguage: 'en',
    };
    const repoMock = {
      findFirstWithPreferences: async () => existing,
      saveSettings: async (entity: any) => {
        savedCount += 1;
        return entity;
      },
    };
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };

    const useCase = new GetOrCreateDefaultUserSettingsUseCase(loggerMock as any, repoMock as any);
    const result = await useCase.execute();

    expect(result).toBe(existing as any);
    expect(result.defaultTimeout).toBe(600_000);
    expect(savedCount).toBe(0);
  });
});
