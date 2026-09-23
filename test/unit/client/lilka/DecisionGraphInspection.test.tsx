import { expect, it } from 'bun:test';
import { AgentRuntimeInspector } from '@/server/lilka/agents/application/services/agent-runtime-inspection.service';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

it('reports the saved graph questions, routes and revision without provider secrets (CSOL-11/19/22)', async () => {
  const graph = createSystemOneGraphPreset();
  graph.revision = 7;
  graph.nodes.push({
    id: 'risk',
    kind: 'score',
    prompt: 'Risk score?',
    enabled: true,
    order: 2,
    legend: [{ id: 'low', label: 'Low', value: 0 }],
    ranges: [{ id: 'low', minimum: 0, maximum: 1 }],
  });
  const result = await new AgentRuntimeInspector().inspect({
    projectId: 'project-1',
    agent: {
      id: 'agent-1',
      scopeProjectId: 'project-1',
      decisionGraph: graph,
      resolvedExecutionSequence: [
        {
          type: 'model',
          id: 'jev-1',
          entity: {
            name: 'Jev',
            interactionKind: 'choice',
            outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
            apiKey: 'protected-secret',
          },
        },
      ],
    },
  });
  expect(result.decisionGraph?.version).toBe(1);
  expect(result.decisionGraph?.revision).toBe(7);
  expect(result.decisionGraph?.questions.map(({ id, kind }) => ({ id, kind }))).toEqual([
    { id: 'next_action', kind: 'choice' },
    { id: 'arguments', kind: 'choice' },
    { id: 'risk', kind: 'score' },
  ]);
  expect(result.decisionGraph?.routes.find((route) => route.id === 'choose_tool')).toEqual({
    id: 'choose_tool',
    from: 'next_action',
    port: 'authorized_tools',
    to: 'arguments',
    priority: 0,
    enabled: true,
  });
  expect(
    (result.operations[0]?.contract as { providerNeutral: { questions: Array<{ id: string; kind: string }> } }).providerNeutral.questions.map(
      ({ id, kind }) => ({ id, kind }),
    ),
  ).toEqual([
    { id: 'next_action', kind: 'choice' },
    { id: 'arguments', kind: 'choice' },
    { id: 'risk', kind: 'score' },
  ]);
  expect(JSON.stringify(result)).not.toContain('protected-secret');
});

it('marks unsupported configured questions incompatible before execution (CSOL-11)', async () => {
  const graph = createSystemOneGraphPreset();
  graph.nodes.push({
    id: 'risk',
    kind: 'score',
    prompt: 'Risk?',
    enabled: true,
    order: 2,
    legend: [{ id: 'low', label: 'Low', value: 0 }],
    ranges: [{ id: 'low', minimum: 0, maximum: 1 }],
  });
  const result = await new AgentRuntimeInspector().inspect({
    projectId: 'project-1',
    agent: {
      id: 'agent-1',
      scopeProjectId: 'project-1',
      decisionGraph: graph,
      resolvedExecutionSequence: [
        { type: 'model', id: 'legacy-1', entity: { name: 'Legacy', interactionKind: 'choice', outputModalities: ['decision:choice'] } },
      ],
    },
  });
  expect(result.operations[0]?.status).toBe('incompatible');
  expect(result.decisionGraph?.diagnostics).toEqual([{ code: 'unsupported_question_kind', message: 'risk: score is unsupported by the selected Engine' }]);
});
