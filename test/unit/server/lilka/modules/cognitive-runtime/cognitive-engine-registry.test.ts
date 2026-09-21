import { describe, expect, it } from 'bun:test';
import { DecisionModelRegistryService } from '@/server/lilka/cognitive-runtime/application/services/decision-model-registry.service';
import { CognitiveEngineRefSchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';
import { ModelDecisionAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/model-decision.adapter';

const id = '00000000-0000-4000-8000-000000000001';
const engine = (kind: 'model' | 'decision' | 'acp') => CognitiveEngineRefSchema.parse({ kind, id });
const decision = {
  id,
  name: 'Choice engine',
  backendKind: 'fake',
  externalModelId: 'configured-choice',
  config: { mode: 'configured' },
  supportsSpeculativeFanOut: false,
  provider: { apiKey: 'private-key' },
};
const model = {
  id,
  name: 'Configured local model',
  provider: { name: 'local', baseUrl: 'http://localhost:1234' },
  supportsTools: true,
};

describe('registry projects configured engines into the existing decision contract (CRU-03/04/05)', () => {
  it('resolves decision metadata and settings without inference or configuration copies', async () => {
    const fake = new FakeDecisionModelAdapter();
    const registry = new DecisionModelRegistryService({ findOne: async () => decision } as never, fake);
    const resolved = await registry.resolveEngine(engine('decision'));
    expect(resolved).toEqual({
      ref: engine('decision'),
      name: 'Choice engine',
      adapter: fake,
      backend: 'fake',
      capabilities: ['selection', 'structured_output', 'confidence'],
      supportsSpeculativeFanOut: false,
      backendConfig: decision.config,
      externalModelId: 'configured-choice',
      apiKey: 'private-key',
    });
  });

  it('resolves model identity using its existing provider and never claims confidence or fan-out', async () => {
    const registry = new DecisionModelRegistryService(
      {} as never,
      new FakeDecisionModelAdapter(),
      undefined,
      { findOne: async () => model } as never,
      {
        getModelInstanceAsync: async () => {
          throw new Error('Registry must not invoke provider');
        },
      } as never,
    );
    const resolved = await registry.resolveEngine(engine('model'));
    expect(resolved?.adapter).toBeInstanceOf(ModelDecisionAdapter);
    expect(resolved?.ref).toEqual(engine('model'));
    expect(resolved?.name).toBe('Configured local model');
    expect(resolved?.externalModelId).toBe('Configured local model');
    expect(resolved?.capabilities).toEqual(['generation', 'reasoning', 'coding', 'selection', 'ranking', 'structured_output', 'tool_calling']);
    expect(resolved?.supportsSpeculativeFanOut).toBe(false);
  });

  it('routes a Laya decision model through the System One adapter without requiring provider credentials', async () => {
    const systemOne = { capabilities: () => ({ confidence: true }) };
    const registry = new DecisionModelRegistryService(
      {
        findOne: async () => ({
          ...decision,
          name: 'Laya (local MLX)',
          backendKind: 'laya',
          provider: undefined,
          config: { backend: 'laya', endpoint: 'http://127.0.0.1:1235/v1/systemone' },
        }),
      } as never,
      new FakeDecisionModelAdapter(),
      systemOne as never,
    );

    const resolved = await registry.resolveEngine(engine('decision'));
    expect(resolved?.adapter).toBe(systemOne);
    expect(resolved?.backend).toBe('laya');
    expect(resolved?.apiKey).toBeUndefined();
    expect(resolved?.backendConfig).toEqual({ backend: 'laya', endpoint: 'http://127.0.0.1:1235/v1/systemone' });
  });

  it('does not invent an adapter for an ACP or an unavailable model/provider', async () => {
    for (const found of [null, { ...model, provider: undefined }]) {
      const registry = new DecisionModelRegistryService(
        {} as never,
        new FakeDecisionModelAdapter(),
        undefined,
        { findOne: async () => found } as never,
        {} as never,
      );
      expect(await registry.resolveEngine(engine('model'))).toBeNull();
      expect(await registry.resolveEngine(engine('acp'))).toBeNull();
    }
  });
});
