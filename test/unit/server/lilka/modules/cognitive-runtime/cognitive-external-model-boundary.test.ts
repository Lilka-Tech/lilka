import 'reflect-metadata';
import { expect, test } from 'bun:test';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { CognitiveEngineCatalogService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-engine-catalog.service';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { DecisionModelRegistryService } from '@/server/lilka/cognitive-runtime/application/services/decision-model-registry.service';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import type { DecisionRequest } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';
import { ModelDecisionAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/model-decision.adapter';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { withCognitivePolicy, withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { emptyFreeModelPool } from '../../../../../fixtures/cognitive-runtime/empty-free-model-pool.fake';

const external = { kind: 'model', id: '40000000-0000-4000-8000-000000000001' } as const;
const backup = { kind: 'model', id: '40000000-0000-4000-8000-000000000002' } as const;
const entity = {
  id: external.id,
  name: 'Existing subscription model',
  supportsTools: true,
  inputModalities: ['text', 'image'],
  provider: { name: 'github-copilot-account', baseUrl: 'copilot://local', apiKey: '', authFields: [] },
} as ModelEntity;
const unsupported = { code: 'COGNITIVE_OPERATION_UNSUPPORTED', reason: 'provider_requires_external_loop' };
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const request: DecisionRequest = {
  domain: 'tool_routing',
  timeoutMs: 1000,
  state: { stateVersion: 'one', agentId: external.id, goal: 'Complete', availableTools: [], permissions: {}, constraints: {} },
  space: {
    domain: 'tool_routing',
    candidateSetVersion: 'one',
    questions: [{ id: 'action', instruction: 'Choose', kind: 'choice', options: [{ id: 'DONE', label: 'Done', kind: 'action' }] }],
  },
};
function fixture() {
  const factories: string[] = [];
  const effects: string[] = [];
  const model: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: 'probe',
    modelId: 'probe',
    supportedUrls: {},
    doGenerate: async () => {
      effects.push('generated');
      return {
        content: [{ type: 'text', text: '{"selections":[{"questionId":"action","candidateId":"DONE"}]}' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      };
    },
    doStream: async () => {
      throw new Error('Not needed');
    },
  };
  const ai = new AiPort(
    { info() {} } as never,
    {
      create: async (config: { providerName: string }) => {
        factories.push(config.providerName);
        return model;
      },
    } as never,
    new OAuthProviderAdapter({} as never, {} as never),
  );
  const models = {
    find: async () => [entity],
    findOne: async ({ where }: { where: { id: string } }) =>
      where.id === external.id ? entity : { ...entity, id: backup.id, provider: { ...entity.provider, name: 'configured-compatible' } },
  };
  const catalog = new CognitiveEngineCatalogService(models as never, { find: async () => [] } as never, { find: async () => [] } as never, {} as never);
  const events: Record<string, unknown>[] = [];
  const router = new CognitiveModelRouterService(
    models as never,
    ai,
    emptyFreeModelPool as never,
    {
      recordCognitiveOperation: async (event: Record<string, unknown>) => {
        events.push(event);
      },
    } as never,
  );
  return { ai, models, catalog, router, factories, effects, events };
}
const policy = (operation = 'loop', fallbackOn: string[] = [], engines = [external]) =>
  CognitivePolicySchema.parse({ version: 1, controller: 'generative', routes: { [operation]: { engines, fallbackOn } } });

test('CRU-04/05/27 catalog does not advertise a language-model adapter for an external SDK provider', async () => {
  const f = fixture();
  expect(await f.catalog.list()).toEqual([{ ref: external, name: entity.name, capabilities: [], unavailableReason: 'provider_requires_external_loop' }]);
  expect(await f.catalog.inspect(policy())).toContainEqual(expect.objectContaining({ engine: external, code: 'COGNITIVE_ENGINE_UNAVAILABLE' }));
  expect(f.factories).toEqual([]);
});

test('CRU-05/27 selection refuses the external provider before model factory or inference', async () => {
  const f = fixture();
  const registry = new DecisionModelRegistryService({} as never, new FakeDecisionModelAdapter(), undefined, f.models as never, f.ai);
  expect((await registry.resolveEngine(external))?.capabilities).not.toContain('selection');
  await expect(new ModelDecisionAdapter(f.ai, entity).decide(request)).rejects.toMatchObject(unsupported);
  expect(f.factories).toEqual([]);
  expect(f.effects).toEqual([]);
});

test('CRU-05/27 every explicit generative role rejects the external provider before incorrect custom OpenAI resolution', async () => {
  const f = fixture();
  for (const operation of ['loop', 'generation', 'reasoning', 'coding', 'memory_write'] as const) {
    await expect(f.router.createModel(policy(operation), operation, {}).doGenerate({ prompt: [] })).rejects.toMatchObject(unsupported);
  }
  expect(f.factories).toEqual([]);
  expect(f.effects).toEqual([]);
  expect(f.events.some((event) => event.outcome === 'completed')).toBe(false);
});

test('CRU-27 the actual AiPort boundary rejects a configured external provider even when a caller bypasses the catalog and router', async () => {
  const f = fixture();
  await expect(
    withCognitivePolicy(policy(), () =>
      withConfiguredInvocation(external, 'loop', () => f.ai.getModelInstanceAsync({ name: entity.name, provider: entity.provider })),
    ),
  ).rejects.toMatchObject(unsupported);
  expect(f.factories).toEqual([]);
  expect(f.effects).toEqual([]);
});

test('CRU-07 external adapter unavailability invokes only an explicitly permitted unsupported fallback', async () => {
  const f = fixture();
  const configured = CognitivePolicySchema.parse({
    version: 1,
    controller: 'generative',
    routes: { generation: { engines: [external, backup], fallbackOn: ['unsupported'] } },
  });
  await f.router.createModel(configured, 'generation', {}).doGenerate({ prompt: [] });
  expect(f.factories).toEqual(['configured-compatible']);
  expect(f.effects).toEqual(['generated']);
  expect(f.events.find((event) => event.outcome === 'fallback')).toMatchObject({ engine: external, destination: backup, reason: 'unsupported' });
});
