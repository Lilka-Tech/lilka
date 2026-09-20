import { expect, test } from 'bun:test';
import { mergeRuntimeBehaviorSnapshots } from '@/server/shared/cognitive/merge-runtime-behavior-snapshots';
import { applyProjectRuntimeContextPolicy } from '@/server/shared/cognitive/project-runtime-context-policy';

const projectBase = {
  'agent-controller': {
    enabled: true,
    prompts: { controllerMode: 'generative', executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' },
  },
  'tool-routing': {
    enabled: true,
    prompts: { executorKind: 'model', modelId: '11111111-1111-4111-8111-111111111111' },
  },
} as const;

test('jev-operator profile overrides controller and tool routing', () => {
  const merged = mergeRuntimeBehaviorSnapshots(projectBase, 'jev-operator', null, {
    agentModelId: '33333333-3333-4333-8333-333333333333',
  });
  const policy = applyProjectRuntimeContextPolicy({ cognitivePolicy: null }, merged, undefined, {
    jevDecisionModelId: '22222222-2222-4222-8222-222222222222',
  });
  expect(policy.controller).toBe('closed');
  expect(policy.routes.loop?.engines[0]).toEqual({ kind: 'decision', id: '22222222-2222-4222-8222-222222222222' });
  expect(policy.routes.tool_selection?.engines[0]).toEqual({ kind: 'decision', id: '22222222-2222-4222-8222-222222222222' });
});

test('agent sparse override merges prompts on top of project', () => {
  const merged = mergeRuntimeBehaviorSnapshots(projectBase, 'inherit', {
    'tool-routing': { prompts: { deniedToolNames: 'run_shell' } },
  });
  const policy = applyProjectRuntimeContextPolicy({ cognitivePolicy: null }, merged);
  expect(policy.toolFilter?.denied).toEqual(['run_shell']);
});
