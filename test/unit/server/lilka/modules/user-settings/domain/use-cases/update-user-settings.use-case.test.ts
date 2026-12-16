import { describe, expect, it } from 'bun:test';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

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

  it('validates catalog transcription model and credentials before persisting and preserves explicit primary credentials', async () => {
    let updates = 0;
    const modelsById: Record<string, any> = {
      'm-gen': {
        id: 'm-gen',
        interactionKind: 'generative',
        provider: { name: ProviderName.OPENAI, configurationRequired: false, apiKey: 'primary', credentials: [] },
      },
      'm-unconfigured': {
        id: 'm-unconfigured',
        interactionKind: 'transcription',
        provider: { name: ProviderName.OPENAI, configurationRequired: true, apiKey: null, credentials: [] },
      },
      'm-remote': {
        id: 'm-remote',
        interactionKind: 'transcription',
        provider: {
          name: ProviderName.OPENAI,
          configurationRequired: false,
          apiKey: 'primary',
          credentials: [{ id: 'extra', apiKey: 'extra-secret' }],
        },
      },
      'm-named-only': {
        id: 'm-named-only',
        interactionKind: 'transcription',
        provider: {
          name: ProviderName.OPENAI,
          configurationRequired: false,
          apiKey: null,
          credentials: [{ id: 'extra', apiKey: 'extra-secret' }],
        },
      },
      'm-local': {
        id: 'm-local',
        interactionKind: 'transcription',
        provider: { name: ProviderName.WHISPER_LOCAL, configurationRequired: false, apiKey: null, credentials: [] },
      },
    };
    const dataSource = {
      getRepository: () => ({
        findOne: async ({ where: { id } }: { where: { id: string } }) => modelsById[id] ?? null,
      }),
    };
    const useCase = new UpdateUserSettingsUseCase(
      { info: () => {} } as any,
      {
        updateSettings: async () => {
          updates++;
        },
      } as any,
      { execute: async () => ({ id: 's-1', transcriptionModelId: null, transcriptionCredentialId: null }) } as any,
      dataSource as any,
    );

    await expect(useCase.execute({ id: 's-1', transcriptionModelId: 'missing' as any })).rejects.toThrow('não existe mais');
    await expect(useCase.execute({ id: 's-1', transcriptionModelId: 'm-gen' as any })).rejects.toThrow('categoria Transcrição');
    await expect(useCase.execute({ id: 's-1', transcriptionModelId: 'm-unconfigured' as any })).rejects.toThrow('precisa ser configurado');
    await expect(
      useCase.execute({
        id: 's-1',
        transcriptionModelId: 'm-remote' as any,
        transcriptionCredentialId: 'missing',
      }),
    ).rejects.toThrow('não existe neste provider');
    await expect(
      useCase.execute({
        id: 's-1',
        transcriptionModelId: 'm-named-only' as any,
        transcriptionCredentialId: null,
      }),
    ).rejects.toThrow('credencial explícita');
    expect(updates).toBe(0);

    await useCase.execute({
      id: 's-1',
      transcriptionModelId: 'm-remote' as any,
      transcriptionCredentialId: null,
    });
    expect(updates).toBe(1);

    await useCase.execute({
      id: 's-1',
      transcriptionModelId: 'm-local' as any,
      transcriptionCredentialId: null,
    });
    expect(updates).toBe(2);
  });
});
