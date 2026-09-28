import { expect, it } from 'bun:test';
import { AgentRuntimeInspector } from '@/server/lilka/agents/application/services/agent-runtime-inspection.service';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

// Decision Card v2 (Phase G) — the System 1 agent embeds a SINGLE `decision` whose typed
// questions live inside the node. The inspector flattens those nested questions (plus any
// dormant top-level question nodes) and reports the graph's routes/revision.

it('reports the saved graph questions, routes and revision without provider secrets (CSOL-11/19/22)', async () => {
  const graph = createSystemOneGraphPreset();
  graph.revision = 7;
  // A dormant top-level score node exercises the mixed flatten path (top-level + decision).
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
  // The dormant top-level `risk` node is listed first, then the single decision's questions.
  expect(result.decisionGraph?.questions.map(({ id, kind }) => ({ id, kind }))).toEqual([
    { id: 'risk', kind: 'score' },
    { id: 'can_complete', kind: 'choice' },
  ]);
  expect(result.decisionGraph?.routes.find((route) => route.id === 'route_complete')).toEqual({
    id: 'route_complete',
    from: 'decision',
    port: 'can_complete:complete',
    to: 'completed',
    priority: 0,
    enabled: true,
  });
  expect(
    (result.operations[0]?.contract as { providerNeutral: { questions: Array<{ id: string; kind: string }> } }).providerNeutral.questions.map(
      ({ id, kind }) => ({ id, kind }),
    ),
  ).toEqual([
    { id: 'risk', kind: 'score' },
    { id: 'can_complete', kind: 'choice' },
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

it('reports a missing fixed Tool in the target Agent before execution without substituting another Tool (CSOL-22/24)', async () => {
  const graph = createSystemOneGraphPreset();
  graph.nodes.push({ id: 'save_memory', kind: 'tool', toolId: 'memory_write', argumentSource: 'fixed', arguments: {} });
  const result = await new AgentRuntimeInspector().inspect({
    projectId: 'target-project',
    agent: {
      id: 'copied-agent',
      scopeProjectId: 'target-project',
      decisionGraph: graph,
      toolCallPermissions: [{ tool: { name: 'safe_search' } }],
      resolvedExecutionSequence: [{ type: 'model', id: 'jev-1', entity: { name: 'Jev', interactionKind: 'choice', outputModalities: ['decision:choice'] } }],
    },
  });
  expect(result.decisionGraph?.questions.map(({ id }) => id)).toContain('can_complete');
  expect(result.decisionGraph?.diagnostics).toContainEqual({
    code: 'unavailable_tool_reference',
    message: 'save_memory: Tool memory_write is unavailable in this Agent',
  });
  expect(result.operations[0]?.status).toBe('incompatible');
  expect(result.operations[0]?.capabilityScope.allowed).toEqual(['safe_search']);
});

it('does not flag a dynamic selected Tool or an authorized fixed Tool (CSOL-22)', async () => {
  const graph = createSystemOneGraphPreset();
  graph.nodes.push({ id: 'safe', kind: 'tool', toolId: 'safe_search', argumentSource: 'fixed' });
  const result = await new AgentRuntimeInspector().inspect({
    projectId: 'project-1',
    agent: {
      id: 'agent-1',
      scopeProjectId: 'project-1',
      decisionGraph: graph,
      toolCallPermissions: [{ tool: { name: 'safe_search' } }],
      resolvedExecutionSequence: [{ type: 'model', id: 'jev-1', entity: { name: 'Jev', interactionKind: 'choice', outputModalities: ['decision:choice'] } }],
    },
  });
  expect(result.decisionGraph?.diagnostics).toEqual([]);
  expect(result.operations[0]?.status).toBe('compatible');
});

it('reports a missing System 1 Engine before execution without selecting a generative substitute (CSOL-22)', async () => {
  const result = await new AgentRuntimeInspector().inspect({
    projectId: 'project-1',
    agent: {
      id: 'agent-1',
      scopeProjectId: 'project-1',
      decisionGraph: createSystemOneGraphPreset(),
      resolvedExecutionSequence: [{ type: 'model', id: 'fallback', entity: { name: 'Fallback', interactionKind: 'generative' } }],
    },
  });
  expect(result.decisionGraph?.diagnostics).toContainEqual({
    code: 'unavailable_engine_reference',
    message: 'System 1 Engine is unavailable for this graph',
  });
  expect(result.decisionGraph?.questions[0]?.id).toBe('can_complete');
});
