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
