import { expect, test } from 'bun:test';
import { applyProjectRuntimeContextPolicy } from '@/server/shared/cognitive/project-runtime-context-policy';

const modelId = '11111111-1111-4111-8111-111111111111';

test('project memory behavior overrides agent memory settings and installs selection route', () => {
  const policy = applyProjectRuntimeContextPolicy(
    { cognitivePolicy: null },
    {
      'memory-context': {
        enabled: true,
        prompts: {
          modelId,
          retrieval: 'true',
          scopes: 'user,project',
          maxResults: '4',
          selectionFallback: 'retrieval_order',
          writeMode: 'tools',
        },
      },
    },
  );
  expect(policy.memory.retrieval).toBe(true);
  expect(policy.memory.maxResults).toBe(4);
  expect(policy.routes.memory_selection?.engines[0]).toEqual({ kind: 'model', id: modelId });
});

test('agent-controller behavior replaces the loop route', () => {
  const policy = applyProjectRuntimeContextPolicy(
    { cognitivePolicy: null },
    {
      'agent-controller': {
        enabled: true,
        prompts: { controllerMode: 'generative', executorKind: 'model', modelId },
      },
    },
  );
  expect(policy.controller).toBe('generative');
  expect(policy.routes.loop?.engines[0]).toEqual({ kind: 'model', id: modelId });
});

test('enabled reasoning tool installs a dedicated route stripped from legacy preset noise', () => {
  const policy = applyProjectRuntimeContextPolicy(
    { cognitivePolicy: null },
    {
      'reasoning-auxiliary': { enabled: true, prompts: { modelId: '33333333-3333-4333-8333-333333333333' } },
    },
  );
  expect(policy.routes.reasoning?.engines[0]).toEqual({ kind: 'model', id: '33333333-3333-4333-8333-333333333333' });
  expect(policy.routes.tool_selection).toBeUndefined();
});

test('tool-routing installs tool_filter from prompts', () => {
  const policy = applyProjectRuntimeContextPolicy(
    { cognitivePolicy: null },
    {
      'tool-routing': {
        enabled: true,
        prompts: {
          executorKind: 'decision',
          decisionModelId: '22222222-2222-4222-8222-222222222222',
          deniedToolNames: 'run_shell',
          allowedToolNames: 'read_file',
        },
      },
    },
    undefined,
    { jevDecisionModelId: '22222222-2222-4222-8222-222222222222' },
  );
  expect(policy.toolFilter).toEqual({ denied: ['run_shell'], allowed: ['read_file'] });
  expect(policy.routes.tool_selection?.engines[0]).toEqual({ kind: 'decision', id: '22222222-2222-4222-8222-222222222222' });
});

test('tool-routing resolves @jev alias when composing policy', () => {
  const jevId = '22222222-2222-4222-8222-222222222222';
  const policy = applyProjectRuntimeContextPolicy(
    { cognitivePolicy: null },
    {
      'tool-routing': {
        enabled: true,
        prompts: { executorKind: 'decision', decisionModelId: '@jev' },
      },
    },
    undefined,
    { jevDecisionModelId: jevId },
  );
  expect(policy.routes.tool_selection?.engines[0]).toEqual({ kind: 'decision', id: jevId });
});

test('engine denylist behavior sets deniedEngines from prompts', () => {
  const denied = 'decision:22222222-2222-4222-8222-222222222222';
  const policy = applyProjectRuntimeContextPolicy({ cognitivePolicy: null }, {}, { enabled: true, prompts: { deniedRefs: denied } });
  expect(policy.deniedEngines).toEqual([{ kind: 'decision', id: '22222222-2222-4222-8222-222222222222' }]);
});

test('closed controller with generation auxiliary applies System 1 First escalation', () => {
  const policy = applyProjectRuntimeContextPolicy(
    { cognitivePolicy: null },
    {
      'agent-controller': {
        enabled: true,
        prompts: { controllerMode: 'closed', decisionModelId: '22222222-2222-4222-8222-222222222222', closedEscalationMode: 'generation' },
      },
      'generation-auxiliary': { enabled: true, prompts: { modelId } },
      'tool-routing': {
        enabled: true,
        prompts: { executorKind: 'decision', decisionModelId: '22222222-2222-4222-8222-222222222222' },
      },
    },
  );
  expect(policy.routes.loop?.escalateTo).toBe('generation');
  expect(policy.routes.generation?.engines[0]).toEqual({ kind: 'model', id: modelId });
});

test('disabled memory behavior turns off retrieval for the project overlay', () => {
  const policy = applyProjectRuntimeContextPolicy({ cognitivePolicy: null }, { 'memory-context': { enabled: false, prompts: {} } });
  expect(policy.memory.retrieval).toBe(false);
  expect(policy.routes.memory_selection).toBeUndefined();
});
