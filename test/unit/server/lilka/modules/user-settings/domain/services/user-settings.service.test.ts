import { describe, expect, it } from 'bun:test';
import { UserSettingsService } from '@/server/lilka/user-settings/domain/services/user-settings.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UserSettingsService', () => {
  it('queries user settings by id', async () => {
    let capturedId: string | undefined;

    const userSettingsRepositoryMock = {
      findFirstWithPreferences: async () => null,
      findByIdWithPreferencesOrFail: async (id: string) => {
        capturedId = id;
        return { id, toolExecutionMode: 'auto' };
      },
      createSettingsDraft: (data: any) => data,
      saveSettings: async (data: any) => data,
      updateSettings: async () => {},
      createPreference: async (data: any) => data,
      deletePreference: async () => true,
      findPreferencesBySettingsId: async () => [],
    };

    const service = new UserSettingsService(
      createPinoLoggerMock() as any,
      userSettingsRepositoryMock as any,
    );

    const result = await service.getById('s-1');
    expect(result.id).toBe('s-1');
    expect(capturedId).toBe('s-1');
  });
});
