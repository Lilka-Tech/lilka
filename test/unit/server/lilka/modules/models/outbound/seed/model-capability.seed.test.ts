import { describe, expect, it } from 'bun:test';
import { ModelCapabilitySeed } from '@/server/lilka/models/outbound/seed/model-capability.seed';

function createMockHttpPort(responseBody: unknown) {
  return {
    get: async () => [{ statusCode: 200, body: responseBody }, null],
  };
}

function createMockUseCases(models: any[]) {
  const updates: any[] = [];
  return {
    queryModelsUseCase: {
      execute: async () => models,
    },
    bulkUpdateCapabilitiesUseCase: {
      execute: async (data: any[]) => {
        updates.push(...data);
      },
    },
    _updates: updates,
  };
}

function createMockLogger() {
  return { info: () => {}, warn: () => {}, error: () => {} };
}

describe('ModelCapabilitySeed', () => {
  it('enriches technical metadata without copying OpenRouter prices to direct providers', async () => {
    const openRouterResponse = {
      data: [
        {
          id: 'openai/gpt-4o',
          architecture: {
            input_modalities: ['text', 'image'],
            output_modalities: ['text'],
          },
          pricing: {
            prompt: '0.0000025',
            completion: '0.00001',
          },
        },
        {
          id: 'anthropic/claude-3.5-sonnet',
          architecture: {
            input_modalities: ['text', 'image'],
            output_modalities: ['text'],
          },
          pricing: {
            prompt: '0.000003',
            completion: '0.000015',
          },
        },
      ],
    };

    const localModels = [
      { id: 'uuid-1', name: 'gpt-4o', provider: { name: 'openai' } },
      { id: 'uuid-2', name: 'claude-3.5-sonnet', provider: { name: 'anthropic' } },
      { id: 'uuid-3', name: 'my-local-model', provider: { name: 'ollama' } },
    ];

    const mocks = createMockUseCases(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(2);
    expect(mocks._updates[0]).toEqual({
      id: 'uuid-1',
      openRouterId: 'openai/gpt-4o',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
      pricePerMTokensIn: undefined,
      pricePerMTokensOut: undefined,
      pricePerMTokensCachedIn: undefined,
    });
    expect(mocks._updates[1]).toEqual({
      id: 'uuid-2',
      openRouterId: 'anthropic/claude-3.5-sonnet',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
      pricePerMTokensIn: undefined,
      pricePerMTokensOut: undefined,
      pricePerMTokensCachedIn: undefined,
    });
  });

  it('imports exact OpenRouter pricing including cached input', async () => {
    const mocks = createMockUseCases([{ id: 'uuid-1', name: 'openai/gpt-4o', provider: { name: 'openrouter' } }]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort({
        data: [
          {
            id: 'openai/gpt-4o',
            architecture: { input_modalities: ['text'], output_modalities: ['text'] },
            pricing: { prompt: '0.0000025', completion: '0.00001', input_cache_read: '0.00000125' },
          },
        ],
      }) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates[0]).toMatchObject({ pricePerMTokensIn: 2.5, pricePerMTokensOut: 10, pricePerMTokensCachedIn: 1.25 });
  });

  it('never imports pricing for a local model with an exact OpenRouter id', async () => {
    const mocks = createMockUseCases([{ id: 'uuid-1', name: 'qwen/qwen3.8-27b', provider: { name: 'lmstudio' } }]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort({ data: [{ id: 'qwen/qwen3.8-27b', pricing: { prompt: '0.1', completion: '0.9' } }] }) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );
    await seed.syncCapabilities();
    expect(mocks._updates[0]).toMatchObject({ pricePerMTokensIn: undefined, pricePerMTokensOut: undefined });
  });

  it('skips models without matching OpenRouter entry', async () => {
    const openRouterResponse = { data: [] };
    const localModels = [{ id: 'uuid-1', name: 'gpt-4o', provider: { name: 'openai' } }];

    const mocks = createMockUseCases(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(0);
  });

  it('handles OpenRouter API failure gracefully', async () => {
    const mockHttpPort = {
      get: async () => [{ statusCode: 500, body: null }, null],
    };
    const mocks = createMockUseCases([]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      mockHttpPort as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(0);
  });

  it('uses fuzzy match when exact provider/name does not match', async () => {
    const openRouterResponse = {
      data: [
        {
          id: 'mistralai/mistral-large-latest',
          architecture: {
            input_modalities: ['text'],
            output_modalities: ['text'],
          },
        },
      ],
    };

    const localModels = [{ id: 'uuid-1', name: 'mistral-large-latest', provider: { name: 'mistral' } }];

    const mocks = createMockUseCases(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(1);
    expect(mocks._updates[0].openRouterId).toBe('mistralai/mistral-large-latest');
  });

  it("classifies a Jev-family model as interactionKind='choice' even without an OpenRouter match", async () => {
    // A Jev imported by name only (no OpenRouter catalog entry) must still be marked System 1.
    const mocks = createMockUseCases([{ id: 'uuid-jev', name: 'jev-1.13.0', provider: { name: 'typesafe' } }]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort({ data: [] }) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(1);
    expect(mocks._updates[0]).toMatchObject({
      id: 'uuid-jev',
      interactionKind: 'choice',
      supportsTools: false,
      supportsStreaming: false,
      outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
    });
  });

  it("classifies a Jev imported through OpenRouter as interactionKind='choice'", async () => {
    // A Jev discovered via OpenRouter (id/name contains 'jev') is System 1, not generative.
    const mocks = createMockUseCases([{ id: 'uuid-jev-or', name: 'typesafe/jev', provider: { name: 'openrouter' } }]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort({ data: [{ id: 'typesafe/jev', architecture: { input_modalities: ['text'], output_modalities: ['text'] } }] }) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(1);
    expect(mocks._updates[0]).toMatchObject({ id: 'uuid-jev-or', interactionKind: 'choice' });
    expect(mocks._updates[0].outputModalities).toEqual(['decision:choice', 'decision:noul', 'decision:score']);
  });

  it('never overrides interactionKind for a common generative model', async () => {
    // A normal generative model produces no interactionKind override — it stays 'generative'.
    const mocks = createMockUseCases([{ id: 'uuid-gpt', name: 'gpt-4o', provider: { name: 'openai' } }]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort({ data: [{ id: 'openai/gpt-4o', architecture: { input_modalities: ['text'], output_modalities: ['text'] } }] }) as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(1);
    expect(mocks._updates[0].interactionKind).toBeUndefined();
    expect(mocks._updates[0].supportsTools).toBeUndefined();
  });

  it('enriches manually added Hugging Face models via HF Hub pipeline_tag', async () => {
    const mocks = createMockUseCases([{ id: 'uuid-hf', name: 'Salesforce/blip-image-captioning-large', provider: { name: 'huggingface' } }]);
    const mockHttpPort = {
      get: async (options: { url: string }) => {
        if (options.url.includes('openrouter.ai')) return [{ statusCode: 200, body: { data: [] } }, null];
        if (options.url.includes('Salesforce/blip-image-captioning-large')) {
          return [{ statusCode: 200, body: { id: 'Salesforce/blip-image-captioning-large', pipeline_tag: 'image-to-text' } }, null];
        }
        return [{ statusCode: 404, body: null }, null];
      },
    };
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      mockHttpPort as any,
      mocks.queryModelsUseCase as any,
      mocks.bulkUpdateCapabilitiesUseCase as any,
    );

    await seed.syncCapabilities();

    expect(mocks._updates).toHaveLength(1);
    expect(mocks._updates[0]).toMatchObject({
      id: 'uuid-hf',
      pipelineTag: 'image-to-text',
      inputModalities: ['image'],
      outputModalities: ['text'],
      interactionKind: 'generative',
    });
  });
});
