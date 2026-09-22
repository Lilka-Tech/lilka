import { describe, expect, test } from 'bun:test';
import { resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { withClosedModelSelection } from '@/server/shared/modules/ai/closed-model-selection';
import { bindCognitivePolicy, withCognitivePolicy, withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import { type CognitiveEngineRef, CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const first = { kind: 'model', id: '00000000-0000-4000-8000-000000000001' } as const;
const second = { kind: 'model', id: '00000000-0000-4000-8000-000000000002' } as const;
const policy = (engine: CognitiveEngineRef = first, deniedEngines: unknown[] = []) =>
  CognitivePolicySchema.parse({
    version: 1,
    controller: 'generative',
    routes: { loop: { engines: [engine] }, generation: { engines: [engine] } },
    deniedEngines,
  });
function provider() {
  const calls: string[] = [];
  const instance = {
    specificationVersion: 'v3',
    provider: 'fixture',
    modelId: 'local',
    supportedUrls: {},
    doGenerate: async () => {
      calls.push('generation');
      return {};
    },
    doStream: async () => {
      calls.push('stream');
      return {};
    },
  };
  const port = new AiPort(
    { info() {} } as never,
    {
      create: async () => {
        calls.push('resolution');
        return instance;
      },
    } as never,
  );
  const config = { name: 'local', provider: { name: 'fixture', apiKey: '', baseUrl: '', authFields: [] } };
  return { port, calls, config };
}
async function generate(model: Awaited<ReturnType<AiPort['getModelInstanceAsync']>>) {
  if (typeof model === 'string') throw new Error('unresolved test model');
  return model.doGenerate({ prompt: [] } as never);
}

describe('explicit cognitive invocation boundary (CRU-05/06/27)', () => {
  test('effective inspection metadata survives the runtime authority boundary', async () => {
    const p = provider();
    const effective = resolveEffectiveCognitivePolicy({ agent: policy() });
    await withCognitivePolicy(effective, () =>
      withConfiguredInvocation(first, 'generation', async () => generate(await p.port.getModelInstanceAsync(p.config))),
    );
    expect(p.calls).toEqual(['resolution', 'generation']);
    expect(() => withCognitivePolicy(effective, () => withConfiguredInvocation(second, 'generation', () => {}))).toThrow('engine_not_configured');
  });
  test('legacy provider resolution and cached invocation remain unchanged', async () => {
    const p = provider();
    await generate(await p.port.getModelInstanceAsync(p.config));
    expect(p.calls).toEqual(['resolution', 'generation']);
  });
  test('an ancillary provider resolution in an explicit run cannot choose its own model', async () => {
    const p = provider();
    await expect(withCognitivePolicy(policy(), () => p.port.getModelInstanceAsync(p.config))).rejects.toMatchObject({
      code: 'COGNITIVE_OPERATION_UNSUPPORTED',
      reason: 'unconfigured_invocation',
    });
    expect(p.calls).toEqual([]);
  });
  test('the configured operation authorizes only its referenced engine', async () => {
    const p = provider();
    await withCognitivePolicy(policy(), () =>
      withConfiguredInvocation(first, 'generation', async () => generate(await p.port.getModelInstanceAsync(p.config))),
    );
    expect(p.calls).toEqual(['resolution', 'generation']);
    expect(() => withCognitivePolicy(policy(), () => withConfiguredInvocation(second, 'generation', () => {}))).toThrow('engine_not_configured');
  });
  test('a configured engine cannot be borrowed by an unconfigured operation', () => {
    expect(() => withCognitivePolicy(policy(), () => withConfiguredInvocation(first, 'coding', () => {}))).toThrow('engine_not_configured');
  });
  test('a cached instance is rejected outside its exact operation invocation scope', async () => {
    const p = provider();
    const model = await withCognitivePolicy(policy(), () => withConfiguredInvocation(first, 'generation', () => p.port.getModelInstanceAsync(p.config)));
    await expect(withCognitivePolicy(policy(), async () => generate(model))).rejects.toMatchObject({ reason: 'unconfigured_invocation' });
    await expect(withCognitivePolicy(policy(second), () => withConfiguredInvocation(second, 'generation', async () => generate(model)))).rejects.toMatchObject({
      reason: 'engine_reference_mismatch',
    });
    expect(p.calls).toEqual(['resolution']);
  });
  test('legacy cached instances cannot bypass explicit engine routing', async () => {
    const p = provider();
    const model = await p.port.getModelInstanceAsync(p.config);
    await expect(withCognitivePolicy(policy(), () => withConfiguredInvocation(first, 'generation', async () => generate(model)))).rejects.toMatchObject({
      reason: 'engine_reference_missing',
    });
    expect(p.calls).toEqual(['resolution']);
  });
  test('named children can use their own routes but inherit every ancestor denial', async () => {
    const p = provider();
    await withCognitivePolicy(policy(), () =>
      withCognitivePolicy(policy(second), () =>
        withConfiguredInvocation(second, 'generation', async () => generate(await p.port.getModelInstanceAsync(p.config))),
      ),
    );
    expect(p.calls).toEqual(['resolution', 'generation']);
    expect(() =>
      withCognitivePolicy(policy(first, [second]), () => withCognitivePolicy(policy(second), () => withConfiguredInvocation(second, 'generation', () => {}))),
    ).toThrow('engine_denied');
    expect(() => withCognitivePolicy(policy(), () => withCognitivePolicy(null, () => {}))).toThrow('child_policy_required');
  });
  test('entering a child policy clears a parent invocation rather than silently inheriting its model', async () => {
    const p = provider();
    await expect(
      withCognitivePolicy(policy(), () =>
        withConfiguredInvocation(first, 'generation', () => withCognitivePolicy(policy(second), () => p.port.getModelInstanceAsync(p.config))),
      ),
    ).rejects.toMatchObject({ reason: 'unconfigured_invocation' });
    expect(p.calls).toEqual([]);
  });
  test('policy authority does not relax the independent closed-generation boundary', async () => {
    const p = provider();
    await expect(
      withoutSystem2(() => withCognitivePolicy(policy(), () => withConfiguredInvocation(first, 'generation', () => p.port.getModelInstanceAsync(p.config)))),
    ).rejects.toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED' });
    expect(p.calls).toEqual([]);
  });
  test('decision engines cannot use their selection token to resolve an unconfigured generative provider', async () => {
    const p = provider();
    const decision = { ...first, kind: 'decision' } as const;
    await expect(
      withCognitivePolicy(policy(decision), () => withConfiguredInvocation(decision, 'loop', () => p.port.getModelInstanceAsync(p.config))),
    ).rejects.toMatchObject({ reason: 'model_engine_required' });
    expect(p.calls).toEqual([]);
  });
  test('concurrent policies and completed invocation scopes cannot leak authority', async () => {
    const p = provider();
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const permitted = withCognitivePolicy(policy(), () =>
      withConfiguredInvocation(first, 'generation', async () => {
        started.resolve();
        await release.promise;
        return generate(await p.port.getModelInstanceAsync(p.config));
      }),
    );
    await started.promise;
    await expect(withCognitivePolicy(policy(second), () => p.port.getModelInstanceAsync(p.config))).rejects.toMatchObject({
      reason: 'unconfigured_invocation',
    });
    release.resolve();
    await permitted;
    await expect(withCognitivePolicy(policy(), () => p.port.getModelInstanceAsync(p.config))).rejects.toMatchObject({ reason: 'unconfigured_invocation' });
    expect(p.calls).toEqual(['resolution', 'generation']);
  });
  test('real HTTP transport permits a closed model selector but remains blocked for open and undispatched calls', async () => {
    let requests = 0;
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch() {
        requests++;
        return Response.json({ selected: 'authorized-candidate' });
      },
    });
    try {
      const result = await withoutSystem2(() =>
        withCognitivePolicy(policy(), () => withConfiguredInvocation(first, 'loop', () => withClosedModelSelection(() => providerFetch(server.url)))),
      );
      expect(await result.json()).toEqual({ selected: 'authorized-candidate' });
      expect(() => withoutSystem2(() => providerFetch(server.url))).toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
      expect(() => withCognitivePolicy(policy(), () => providerFetch(server.url))).toThrow('unconfigured_invocation');
      expect(requests).toBe(1);
    } finally {
      await server.stop(true);
    }
  });
  test('generator policy is snapshotted and applied at actual next calls', async () => {
    const configured = policy();
    const stream = bindCognitivePolicy(
      configured,
      (async function* () {
        yield withConfiguredInvocation(first, 'generation', () => 'authorized');
        return 'done';
      })(),
    );
    configured.routes.generation!.engines = [second];
    expect(await stream.next()).toEqual({ done: false, value: 'authorized' });
    expect(await stream.next()).toEqual({ done: true, value: 'done' });
  });
});
