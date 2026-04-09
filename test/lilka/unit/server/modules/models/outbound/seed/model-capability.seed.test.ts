import { describe, expect, it } from 'bun:test';
import { ModelCapabilitySeed } from '@/server/modules/lilka/models/outbound/seed/model-capability.seed';

function createMockHttpPort(responseBody: unknown) {
  return {
    get: async () => ({ statusCode: 200, body: responseBody }),
  };
}

function createMockModelService(models: any[]) {
  const updates: any[] = [];
  return {
    queryModels: async () => models,
    bulkUpdateCapabilities: async (data: any[]) => {
      updates.push(...data);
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
        },
        {
          id: 'anthropic/claude-3.5-sonnet',
          architecture: {
            input_modalities: ['text', 'image'],
            output_modalities: ['text'],
          },
        },
      ],
    };

    const localModels = [
      { id: 'uuid-1', name: 'gpt-4o', provider: { name: 'openai' } },
      { id: 'uuid-2', name: 'claude-3.5-sonnet', provider: { name: 'anthropic' } },
      { id: 'uuid-3', name: 'my-local-model', provider: { name: 'ollama' } },
    ];

    const mockModelService = createMockModelService(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(2);
    expect(mockModelService._updates[0]).toEqual({
      id: 'uuid-1',
      openRouterId: 'openai/gpt-4o',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
    });
    expect(mockModelService._updates[1]).toEqual({
      id: 'uuid-2',
      openRouterId: 'anthropic/claude-3.5-sonnet',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
    });
  });

  it('skips models without matching OpenRouter entry', async () => {
    const openRouterResponse = { data: [] };
    const localModels = [
      { id: 'uuid-1', name: 'gpt-4o', provider: { name: 'openai' } },
    ];

    const mockModelService = createMockModelService(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(0);
  });

  it('handles OpenRouter API failure gracefully', async () => {
    const mockHttpPort = {
      get: async () => ({ statusCode: 500, body: null }),
    };
    const mockModelService = createMockModelService([]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      mockHttpPort as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(0);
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

    const localModels = [
      { id: 'uuid-1', name: 'mistral-large-latest', provider: { name: 'mistral' } },
    ];

    const mockModelService = createMockModelService(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(1);
    expect(mockModelService._updates[0].openRouterId).toBe('mistralai/mistral-large-latest');
  });
});
