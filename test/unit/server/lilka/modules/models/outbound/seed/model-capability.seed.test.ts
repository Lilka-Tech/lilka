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
  it('matches local models to OpenRouter by provider/name and updates capabilities', async () => {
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
      pricePerMTokensIn: 2.5,
      pricePerMTokensOut: 10,
    });
    expect(mocks._updates[1]).toEqual({
      id: 'uuid-2',
      openRouterId: 'anthropic/claude-3.5-sonnet',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
      pricePerMTokensIn: 3,
      pricePerMTokensOut: 15,
    });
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
});
