import { describe, expect, it, mock } from 'bun:test';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';

describe('UpdateUserSettingsUseCase defaultCapabilityModels', () => {
  function createHarness(modelsById: Record<string, Record<string, unknown>>) {
    const savedPayloads: Record<string, unknown>[] = [];
    const currentSettings = {
      id: '11111111-1111-4111-8111-111111111111',
      transcriptionModelId: null,
      transcriptionCredentialId: null,
      embeddingModelId: null,
      embeddingCredentialId: null,
      defaultCapabilityModels: {},
    };

    const repo = {
      updateSettings: mock(async (_id: string, payload: Record<string, unknown>) => {
        savedPayloads.push(payload);
      }),
    };
    const getById = {
      execute: mock(async () => ({ ...currentSettings, ...(savedPayloads.at(-1) ?? {}) })),
    };
    const dataSource = {
      getRepository: () => ({
        findOne: async ({ where }: { where: { id: string } }) => modelsById[where.id] ?? null,
      }),
    };
    const logger = { info: mock(() => {}), debug: mock(() => {}), warn: mock(() => {}), error: mock(() => {}) };
    const useCase = new UpdateUserSettingsUseCase(logger as never, repo as never, getById as never, dataSource as never);
    return { useCase, savedPayloads, settingsId: currentSettings.id };
  }

  it('accepts a multimodal model for imageGeneration and mirrors transcription/embeddings into legacy columns', async () => {
    const imageId = '22222222-2222-4222-8222-222222222222';
    const transcribeId = '33333333-3333-4333-8333-333333333333';
    const embedId = '44444444-4444-4444-8444-444444444444';
    const { useCase, savedPayloads, settingsId } = createHarness({
      [imageId]: {
        id: imageId,
        name: 'gemini-2.5-flash-image',
        interactionKind: 'generative',
        inputModalities: ['text', 'image'],
        outputModalities: ['text', 'image'],
        provider: { name: 'google', configurationRequired: false, apiKey: 'k' },
      },
      [transcribeId]: {
        id: transcribeId,
        name: 'base',
        interactionKind: 'transcription',
        inputModalities: ['audio'],
        outputModalities: ['text', 'transcription'],
        provider: { name: 'whisper-local', configurationRequired: false },
      },
      [embedId]: {
        id: embedId,
        name: 'nomic-embed-text',
        interactionKind: 'embedding',
        inputModalities: ['text'],
        outputModalities: ['embedding'],
        provider: { name: 'ollama', configurationRequired: false },
      },
    });

    await useCase.execute({
      id: settingsId,
      defaultCapabilityModels: {
        imageGeneration: { modelId: imageId, credentialId: null },
        transcription: { modelId: transcribeId, credentialId: null },
        embeddings: { modelId: embedId, credentialId: null },
      },
    });

    const saved = savedPayloads.at(-1) as Record<string, unknown>;
    expect(saved.transcriptionModelId).toBe(transcribeId);
    expect(saved.embeddingModelId).toBe(embedId);
    expect((saved.defaultCapabilityModels as Record<string, { modelId: string }>).imageGeneration.modelId).toBe(imageId);
  });

  it('rejects assigning a model that lacks the required capability for the slot', async () => {
    const textOnlyId = '55555555-5555-4555-8555-555555555555';
    const { useCase, settingsId } = createHarness({
      [textOnlyId]: {
        id: textOnlyId,
        name: 'deepseek-chat',
        interactionKind: 'generative',
        inputModalities: ['text'],
        outputModalities: ['text'],
        provider: { name: 'deepseek', configurationRequired: false, apiKey: 'k' },
      },
    });

    await expect(
      useCase.execute({
        id: settingsId,
        defaultCapabilityModels: {
          videoGeneration: { modelId: textOnlyId, credentialId: null },
        },
      }),
    ).rejects.toThrow('Geração de Vídeo');
  });
});
