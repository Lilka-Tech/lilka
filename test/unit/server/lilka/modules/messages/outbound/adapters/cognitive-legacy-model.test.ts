import { expect, test } from 'bun:test';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { resolveConfiguredLegacyModel } from '@/server/lilka/messages/outbound/adapters/cognitive-legacy-model';
import { assertConfiguredInvocation, captureConfiguredEngine, withCognitivePolicy } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { type CognitiveEngineRef, CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const own: CognitiveEngineRef = { kind: 'model', id: '11111111-1111-4111-8111-111111111111' };
const other: CognitiveEngineRef = { kind: 'model', id: '22222222-2222-4222-8222-222222222222' };
const policy = (engine = own, deniedEngines: CognitiveEngineRef[] = []) =>
  CognitivePolicySchema.parse({ version: 1, controller: 'generative', routes: { loop: { engines: [engine] } }, deniedEngines });

test('CRU-01/22 factory and cached legacy methods authorize only the exact own engine, then restore the caller scope', async () => {
  const invocations: unknown[] = [];
  await withCognitivePolicy(policy(), async () => {
    const model = (await resolveConfiguredLegacyModel(own, async () => {
      invocations.push(captureConfiguredEngine());
      return {
        specificationVersion: 'v3',
        provider: 'local',
        modelId: 'legacy',
        supportedUrls: {},
        doGenerate: async () => invocations.push(assertConfiguredInvocation()),
        doStream: async () => invocations.push(assertConfiguredInvocation()),
      } as never;
    })) as LanguageModelV3;
    expect(() => assertConfiguredInvocation()).toThrow('unconfigured_invocation');
    await model.doGenerate({ prompt: [] });
    expect(() => assertConfiguredInvocation()).toThrow('unconfigured_invocation');
    await model.doStream({ prompt: [] });
    expect(() => assertConfiguredInvocation()).toThrow('unconfigured_invocation');
  });
  expect(invocations).toEqual([own, { engine: own, operation: 'loop' }, { engine: own, operation: 'loop' }]);
});

test('CRU-05/22 an ancestor deny prevents legacy provider resolution', async () => {
  let resolutions = 0;
  await expect(
    withCognitivePolicy(policy(other, [own]), () => withCognitivePolicy(policy(), () => resolveConfiguredLegacyModel(own, async () => ++resolutions as never))),
  ).rejects.toThrow('engine_denied');
  expect(resolutions).toBe(0);
});

test('CRU-22 a cached sibling model cannot borrow another child policy', async () => {
  let calls = 0;
  const model = (await withCognitivePolicy(policy(), () =>
    resolveConfiguredLegacyModel(own, async () => ({ doGenerate: async () => ++calls, doStream: async () => ++calls }) as never),
  )) as LanguageModelV3;
  await withCognitivePolicy(policy(other), async () => {
    expect(() => model.doGenerate({ prompt: [] })).toThrow('engine_not_configured');
    expect(() => model.doStream({ prompt: [] })).toThrow('engine_not_configured');
  });
  expect(calls).toBe(0);
});

test('CRU-04/22 an unresolved SDK model name cannot bypass the exact provider boundary', async () => {
  await expect(withCognitivePolicy(policy(), () => resolveConfiguredLegacyModel(own, async () => 'unresolved/model' as never))).rejects.toThrow(
    'unresolved_model',
  );
});
