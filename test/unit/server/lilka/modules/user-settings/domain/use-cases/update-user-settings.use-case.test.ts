import { describe, expect, it } from 'bun:test';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { ToolExecutionMode } from '@/server/shared/enums/tools/tool-execution-mode.enum';

describe('UpdateUserSettingsUseCase', () => {
  it('updates settings then fetches the refreshed entity', async () => {
    let updateArgs: { id: string; payload: any } | null = null;
    const repoMock = {
      updateSettings: async (id: string, payload: any) => {
        updateArgs = { id, payload };
      },
    };
    const getByIdMock = {
      execute: async (id: string) => ({ id, toolExecutionMode: ToolExecutionMode.MANUAL }),
    };
    const loggerMock = { setContext: () => {}, info: () => {} };

    const useCase = new UpdateUserSettingsUseCase(loggerMock as any, repoMock as any, getByIdMock as any);

    const result = await useCase.execute({
      id: 's-1',
      toolExecutionMode: ToolExecutionMode.MANUAL,
      defaultTemperature: 0.5,
    });

    expect(result).not.toBeNull();
    expect(result!.id).toBe('s-1');
    expect(updateArgs).not.toBeNull();
    expect(updateArgs!.id).toBe('s-1');
    expect(updateArgs!.payload.toolExecutionMode).toBe(ToolExecutionMode.MANUAL);
    expect(updateArgs!.payload.defaultTemperature).toBe(0.5);
  });
});
