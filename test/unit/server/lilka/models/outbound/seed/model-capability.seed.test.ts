import { describe, expect, it, mock } from 'bun:test';
import type { ModelCapabilityUpdate } from '@/server/lilka/models/domain/use-cases/bulk-update-capabilities.use-case';
import { ModelCapabilitySeed } from '@/server/lilka/models/outbound/seed/model-capability.seed';

describe('ModelCapabilitySeed', () => {
  it('preserves manual capability overrides while enriching non-overridden multimodal and media-only models', async () => {
    const capturedUpdates: ModelCapabilityUpdate[] = [];
    const httpPort = {
      get: mock(async () => [
        {
          statusCode: 200,
          body: {
            data: [
              {
                id: 'google/gemini-2.5-flash-image',
                architecture: {
                  input_modalities: ['text', 'image'],
                  output_modalities: ['text', 'image'],
                },
              },
              {
                id: 'black-forest-labs/flux-1.1-pro',
                architecture: {
                  input_modalities: ['text'],
                  output_modalities: ['image'],
                },
              },
              {
                id: 'openai/gpt-4o',
                architecture: {
                  input_modalities: ['text', 'image'],
                  output_modalities: ['text'],
                },
              },
            ],
          },
        },
        null,
      ]),
    };

    const queryModelsUseCase = {
      execute: mock(async () => [
        {
          id: 'm-manual',
          name: 'gpt-4o',
          interactionKind: 'generative',
          inputModalities: ['text', 'image', 'audio'],
          outputModalities: ['text', 'audio'],
          capabilitiesManualOverride: true,
          provider: { name: 'openai' },
        },
        {
          id: 'm-flux',
          name: 'black-forest-labs/flux-1.1-pro',
          interactionKind: 'generative',
          inputModalities: [],
          outputModalities: [],
          capabilitiesManualOverride: false,
          provider: { name: 'openrouter' },
        },
        {
          id: 'm-hybrid',
          name: 'google/gemini-2.5-flash-image',
          interactionKind: 'generative',
          inputModalities: [],
          outputModalities: [],
          capabilitiesManualOverride: false,
          provider: { name: 'openrouter' },
        },
      ]),
    };

    const bulkUpdateUseCase = {
      execute: mock(async (updates: ModelCapabilityUpdate[]) => {
        capturedUpdates.push(...updates);
      }),
    };

    const logger = { info: mock(() => {}), warn: mock(() => {}), error: mock(() => {}) };
    const seed = new ModelCapabilitySeed(logger as never, httpPort as never, queryModelsUseCase as never, bulkUpdateUseCase as never);
    await seed.syncCapabilities();

    const manualUpdate = capturedUpdates.find((u) => u.id === 'm-manual');
    expect(manualUpdate?.inputModalities).toBeUndefined();
    expect(manualUpdate?.outputModalities).toBeUndefined();
    expect(manualUpdate?.interactionKind).toBeUndefined();

    const fluxUpdate = capturedUpdates.find((u) => u.id === 'm-flux');
    expect(fluxUpdate?.interactionKind).toBe('media');
    expect(fluxUpdate?.outputModalities).toEqual(['image']);
    expect(fluxUpdate?.supportsTools).toBe(false);

    const hybridUpdate = capturedUpdates.find((u) => u.id === 'm-hybrid');
    expect(hybridUpdate?.interactionKind).toBeUndefined();
    expect(hybridUpdate?.inputModalities).toEqual(['text', 'image']);
    expect(hybridUpdate?.outputModalities).toEqual(['text', 'image']);
  });
});
