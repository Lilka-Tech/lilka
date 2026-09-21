import { expect, test } from 'bun:test';
import { ProjectRuntimeContextPolicyService } from '@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service';

test('resolveEffectivePolicySummary includes loop and tool routing engines', async () => {
  const service = new ProjectRuntimeContextPolicyService(
    {
      list: async () => [
        {
          key: 'agent-controller',
          enabled: true,
          prompts: { controllerMode: 'generative', executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' },
        },
        {
          key: 'tool-routing',
          enabled: true,
          prompts: { executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' },
        },
      ],
    } as never,
    undefined,
  );
  const summary = await service.resolveEffectivePolicySummary(
    { cognitivePolicy: null, runtimeProfile: 'inherit', runtimeBehaviorOverrides: null, model: null } as never,
    'project-id',
  );
  expect(summary.loopEngine.kind).toBe('model');
  expect(summary.loopEngine.ref).toBe('11111111-1111-4111-8111-111111111111');
  expect(summary.toolRoutingEngine.kind).toBe('model');
});

test('agent tool-routing override decision @jev resolves in summary after merge', async () => {
  const jevId = '22222222-2222-4222-8222-222222222222';
  const service = new ProjectRuntimeContextPolicyService(
    {
      list: async () => [
        {
          key: 'agent-controller',
          enabled: true,
          prompts: { controllerMode: 'generative', executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' },
        },
        {
          key: 'tool-routing',
          enabled: true,
          prompts: { executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' },
        },
      ],
    } as never,
    {
      findOne: async () => ({ id: jevId, backendKind: 'jev' }),
    } as never,
  );
  const summary = await service.resolveEffectivePolicySummary(
    {
      cognitivePolicy: null,
      runtimeProfile: 'custom',
      runtimeBehaviorOverrides: {
        'tool-routing': { enabled: true, prompts: { executorKind: 'decision', decisionModelId: '@jev' } },
      },
      model: null,
    } as never,
    'project-id',
  );
  expect(summary.toolRoutingEngine.kind).toBe('decision');
  expect(summary.toolRoutingEngine.ref).toBe(jevId);
});

test('explicit agent routes survive an empty project policy and summary uses the same resolved hash', async () => {
  const service = new ProjectRuntimeContextPolicyService({ list: async () => [] } as never, undefined);
  const agent = {
    cognitivePolicy: {
      version: 1,
      controller: 'closed',
      routes: { loop: { engines: [{ kind: 'decision', id: '33333333-3333-4333-8333-333333333333' }] }, tool_selection: { engines: [] } },
      deniedEngines: [],
      toolFilter: { denied: [], allowed: [] },
      memory: { retrieval: false, scopes: [], selectionFallback: 'error', writeMode: 'disabled', maxResults: 0 },
      knowledge: { retrieval: false, selectionFallback: 'error' },
      children: { namedPolicy: 'own', dynamicPolicy: 'inherit_snapshot' },
    },
    runtimeProfile: 'inherit',
    runtimeBehaviorOverrides: null,
    model: null,
  } as never;

  const runtime = await service.resolveEffectivePolicy(agent, 'project-id');
  const summary = await service.resolveEffectivePolicySummary(agent, 'project-id');

  expect(runtime.routes.loop?.engines[0]?.id).toBe('33333333-3333-4333-8333-333333333333');
  expect(summary.effectivePolicyHash).toBe(runtime.effectivePolicyHash);
  expect(summary.provenance['routes.loop']).toEqual({ source: 'agent' });
  expect(summary.compatibilityDiagnostics).toContainEqual({
    code: 'empty_route',
    operation: 'tool_selection',
    message: 'tool_selection has no configured engine',
  });
});
