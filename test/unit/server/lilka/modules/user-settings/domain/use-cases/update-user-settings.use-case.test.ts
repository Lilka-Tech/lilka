import { describe, expect, it } from 'bun:test';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';

describe('UpdateUserSettingsUseCase', () => {
  it('updates settings then fetches the refreshed entity', async () => {
    let updateArgs: { id: string; payload: any } | null = null;
    const repoMock = {
      updateSettings: async (id: string, payload: any) => {
        updateArgs = { id, payload };
      },
    };
    const getByIdMock = {
      execute: async (id: string) => ({ id, defaultTemperature: 0.5 }),
    };
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };

    const useCase = new UpdateUserSettingsUseCase(loggerMock as any, repoMock as any, getByIdMock as any);

    const result = await useCase.execute({
      id: 's-1',
      defaultTemperature: 0.5,
    });

    expect(result).not.toBeNull();
    expect(result!.id).toBe('s-1');
    expect(updateArgs).not.toBeNull();
    expect(updateArgs!.id).toBe('s-1');
    expect(updateArgs!.payload.defaultTemperature).toBe(0.5);
  });
  it('validates remote selection before persisting and preserves explicit primary credentials', async () => {
    let updates = 0;
    const provider = { apiKey: 'primary', credentials: [{ id: 'extra', apiKey: 'extra-secret' }] };
    const useCase = new UpdateUserSettingsUseCase(
      { info: () => {} } as any,
      {
        updateSettings: async () => {
          updates++;
        },
      } as any,
      { execute: async () => ({ id: 's-1', transcriptionBackend: 'whisper-local' }) } as any,
      { findOneBy: async () => provider } as any,
    );
    await expect(useCase.execute({ id: 's-1', transcriptionBackend: 'openai-compatible' })).rejects.toThrow('Choose');
    await expect(
      useCase.execute({
        id: 's-1',
        transcriptionBackend: 'openai-compatible',
        transcriptionProviderId: 'p',
        transcriptionModel: 'whisper-1',
        transcriptionCredentialId: 'missing',
      }),
    ).rejects.toThrow('does not exist');
    expect(updates).toBe(0);
    await useCase.execute({
      id: 's-1',
      transcriptionBackend: 'openai-compatible',
      transcriptionProviderId: 'p',
      transcriptionModel: 'custom-model',
      transcriptionCredentialId: null,
    });
    expect(updates).toBe(1);
  });
});
