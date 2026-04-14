import { describe, expect, it } from 'bun:test';
import { GetUserSettingsByIdUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-user-settings-by-id.use-case';

describe('GetUserSettingsByIdUseCase', () => {
  it('queries user settings by id', async () => {
    let capturedId: string | undefined;

    const userSettingsRepositoryMock = {
      findByIdWithPreferencesOrFail: async (id: string) => {
        capturedId = id;
        return { id, toolExecutionMode: 'auto' };
      },
    };

    const loggerMock = { setContext: () => {}, info: () => {} };

    const useCase = new GetUserSettingsByIdUseCase(
      loggerMock as any,
      userSettingsRepositoryMock as any,
    );

    const result = await useCase.execute('s-1');
    expect(result.id).toBe('s-1');
    expect(capturedId).toBe('s-1');
  });
});
