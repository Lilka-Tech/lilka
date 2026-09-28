import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const engine = new SystemOneEngineAdapter();

// Decision Card v2 (Phase A) — the shipped `createSystemOneGraphPreset()` is now
// SINGLE-DECISION and no longer drives the runtime's legacy `next_action` choice/tool loop.
// That loop stays DORMANT (the runtime code is untouched) and still executes legacy in-memory
// graphs. This suite reproduces the pre-Phase-A "next_action" preset as a RAW inline fixture
// (route (a): a legacy fixture, not schema-validated — the top-level schema now rejects the
// choice/tool kinds) so the dormant runtime behavior it asserts remains covered without any
// dependency on the shipped preset. Mirrors `system-one-engine.adapter.test.ts`.
const legacyPreset = (): DecisionGraphV1 =>
  ({
    version: 1,
    revision: 0,
    entryNodeId: 'next_action',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'next_action',
        kind: 'choice',
        prompt: 'Choose the next action that best serves the user request.',
        enabled: true,
        order: 0,
        options: [{ id: 'blocked', description: 'Stop because no authorized action can make progress' }],
        sources: ['authorized_tools', 'default_responses', 'prior_results'],
      },
      {
        id: 'arguments',
        kind: 'choice',
        prompt: 'Choose schema-derived arguments for the selected Tool.',
        enabled: true,
        order: 1,
        options: [],
        sources: ['schema_arguments'],
      },
      { id: 'invoke_tool', kind: 'tool', toolId: 'selected', selectedCandidate: true, argumentSource: 'schema_choice' },
      { id: 'return_default', kind: 'terminal', result: 'completed', selectedCandidate: 'default_response', reason: 'Entregar a resposta pronta escolhida.' },
      {
        id: 'return_result',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result',
        reason: 'Entregar o resultado de uma Tool já executada.',
      },
      { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'Não foi possível atender ao pedido com as Tools disponíveis.' },
    ],
    edges: [
      { id: 'choose_tool', from: 'next_action', port: 'authorized_tools', to: 'arguments', priority: 0, enabled: true },
      { id: 'choose_default', from: 'next_action', port: 'default_responses', to: 'return_default', priority: 1, enabled: true },
      { id: 'choose_result', from: 'next_action', port: 'prior_results', to: 'return_result', priority: 2, enabled: true },
      { id: 'choose_blocked', from: 'next_action', port: 'blocked', to: 'blocked', priority: 3, enabled: true },
      { id: 'next_action_error', from: 'next_action', port: 'error', to: 'blocked', priority: 4, enabled: true },
      { id: 'next_action_abstain', from: 'next_action', port: 'abstain', to: 'blocked', priority: 5, enabled: true },
      { id: 'arguments_ready', from: 'arguments', port: 'selected', to: 'invoke_tool', priority: 0, enabled: true },
      { id: 'arguments_error', from: 'arguments', port: 'error', to: 'blocked', priority: 1, enabled: true },
      { id: 'arguments_abstain', from: 'arguments', port: 'abstain', to: 'blocked', priority: 2, enabled: true },
      { id: 'repeat_after_tool', from: 'invoke_tool', port: 'success', to: 'next_action', priority: 0, enabled: true },
      { id: 'repeat_after_error', from: 'invoke_tool', port: 'error', to: 'next_action', priority: 1, enabled: true },
    ],
    defaultResponses: [],
  }) as DecisionGraphV1;
const edge = (id: string, from: string, port: string, to: string, priority = 0) => ({ id, from, port, to, priority, enabled: true });
const terminal = (id: string, reason = id) => ({
  id,
  kind: 'terminal' as const,
  result: 'completed' as const,
  reason,
});
const noul = (id: string, order = 0) => ({
  id,
  kind: 'noul' as const,
  prompt: `${id}?`,
  enabled: true,
  order,
  threshold: 0.8,
});
const base = (nodes: DecisionGraphV1['nodes'], edges: DecisionGraphV1['edges'], entryNodeId = nodes[0]?.id ?? null): DecisionGraphV1 => ({
  version: 1,
  revision: 7,
  entryNodeId,
  maxSteps: 12,
  maxProviderCalls: 8,
  nodes,
  edges,
});
const run = async (graph: DecisionGraphV1, answers: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const calls: string[] = [];
  const stream = engine.run({
    model: 'jev',
    engineId: 'jev-engine',
    graph,
    userMessages: ['Assess this request'],
    defaultResponses: [],
    resolveTools: async () => ({}),
    choice: async () => {
      throw new Error('unexpected Choice');
    },
    ask: async (request) => {
      const id = Object.keys(request.questions)[0]!;
      calls.push(id);
      return { answers: { [id]: answers[id] } };
    },
    ...extra,
  });
  const chunks = [];
  let step = await stream.next();
  while (!step.done) {
    chunks.push(step.value);
    step = await stream.next();
  }
  return {
    result: step.value,
    chunks,
    calls,
    path: step.value.providerMetadata?.graphPath as Array<Record<string, unknown>>,
  };
};

describe('configured System 1 execution', () => {
  it('finishes on an unavailable Tool reference when the dormant runtime executes a custom graph (CSOL-24)', async () => {
    // Phase B — CSOL-24 originally saved a legacy noul→tool graph through the Agent API and
    // asserted the inspection `unavailable_tool_reference` diagnostic. Persistence/inspection of a
    // top-level `tool` node is Phase D/E surface and no longer accepted under the Phase A schema.
    // The dormant runtime equivalent is preserved here (route (a)): the engine executes the legacy
    // graph directly and finishes on the unavailable Tool reference instead of running it.
    const graph = base(
      [
        { id: 'check', kind: 'noul', prompt: 'Remember?', enabled: true, order: 0, threshold: 0.8 },
        { id: 'remember', kind: 'tool', toolId: 'memory_write', argumentSource: 'fixed', arguments: {} },
        terminal('done'),
      ],
      [edge('yes', 'check', 'match', 'remember'), edge('saved', 'remember', 'success', 'done')],
    );
    const { result, path } = await run(
      graph,
      { check: { type: 'noul', noul: 0.91 } },
      { resolveTools: async () => ({}) },
    );
    // The graph references `memory_write`, which is not available to the Agent: the runtime must
    // surface the unavailable reference rather than execute a missing Tool.
    expect(result.providerMetadata?.terminal).toMatchObject({ code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE', toolName: 'memory_write' });
    expect(path.some((step) => step.nodeId === 'remember' && step.effect === 'stop')).toBe(false);
  });

  it('executes a configured single-question graph and keeps the selected route (dormant runtime)', async () => {
    // Phase B — the dormant runtime executes an in-memory legacy graph directly through the
    // engine (route (a)); the Agent API persistence round-trip is Phase D/E surface and no longer
    // accepts a top-level `choice` node under the Phase A schema. Coverage of the runtime route
    // selection + revision is preserved by feeding the graph straight to `engine.run`.
    const graph = base(
      [
        {
          id: 'decide',
          kind: 'choice',
          prompt: 'Answer?',
          enabled: true,
          order: 0,
          options: [{ id: 'yes', description: 'Yes' }],
          sources: [],
        },
        terminal('done', 'via saved graph'),
      ],
      [edge('api-route', 'decide', 'yes', 'done')],
    );
    const { result, path } = await run(graph, {
      decide: { type: 'choice', choice: 'yes' },
    });
    expect(result.text).toBe('via saved graph');
    expect(result.providerMetadata?.graphRevision).toBe(7);
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('api-route');
  });

  it('routes a custom Choice answer to its configured terminal and records Engine and revision', async () => {
    const graph = base(
      [
        {
          id: 'next',
          kind: 'choice',
          prompt: 'Next?',
          enabled: true,
          order: 0,
          options: [{ id: 'answer', description: 'Answer now' }],
          sources: [],
        },
        terminal('done', 'answered'),
      ],
      [edge('chosen', 'next', 'answer', 'done')],
    );
    const { result, path, calls } = await run(graph, {
      next: { type: 'choice', choice: 'answer', confidence: 0.9 },
    });
    expect(calls).toEqual(['next']);
    expect(result.text).toBe('answered');
    expect(result.providerMetadata).toMatchObject({
      graphVersion: 1,
      graphRevision: 7,
      graphEngine: 'jev-engine',
    });
    expect(path).toEqual([
      {
        nodeId: 'next',
        kind: 'choice',
        answer: { kind: 'choice', selectedId: 'answer', confidence: 0.9 },
      },
      { nodeId: 'next', kind: 'route', routeId: 'chosen' },
      { nodeId: 'done', kind: 'terminal', effect: 'stop' },
    ]);
  });

  it('evaluates two true Noul questions and executes both configured Tool effects', async () => {
    const effects: string[] = [];
    const graph = base(
      [
        noul('memory'),
        noul('complaint', 1),
        {
          id: 'save',
          kind: 'tool',
          toolId: 'save',
          argumentSource: 'fixed',
          arguments: {},
        },
        {
          id: 'flag',
          kind: 'tool',
          toolId: 'flag',
          argumentSource: 'fixed',
          arguments: {},
        },
      ],
      [edge('next', 'memory', 'match', 'complaint'), edge('save-route', 'memory', 'match', 'save', 2), edge('flag-route', 'complaint', 'match', 'flag', 1)],
    );
    const { path, calls } = await run(
      graph,
      {
        memory: { type: 'noul', noul: 0.91 },
        complaint: { type: 'noul', noul: 0.95 },
      },
      {
        resolveTools: async () => ({
          save: {
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: () => {
              effects.push('save');
              return 'saved';
            },
          },
          flag: {
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: () => {
              effects.push('flag');
              return 'flagged';
            },
          },
        }),
      },
    );
    expect(calls).toEqual(['memory', 'complaint']);
    expect(effects).toEqual(['flag', 'save']);
    expect(path.filter((step) => step.kind === 'tool').map((step) => step.nodeId)).toEqual(['flag', 'save']);
  });

  it('takes the nonmatch route for a false Noul probability', async () => {
    const graph = base(
      [noul('finished'), terminal('continue'), terminal('done')],
      [edge('no', 'finished', 'nonmatch', 'continue'), edge('yes', 'finished', 'match', 'done')],
    );
    const { result, path } = await run(graph, {
      finished: { type: 'noul', noul: 0.2 },
    });
    expect(result.text).toBe('continue');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('no');
  });

  it('routes Score by configured range and blocks on high risk', async () => {
    const graph = base(
      [
        {
          id: 'risk',
          kind: 'score',
          prompt: 'Risk?',
          enabled: true,
          order: 0,
          legend: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 1 },
          ],
          ranges: [{ id: 'high', minimum: 0.7, maximum: 1 }],
        },
        {
          id: 'blocked',
          kind: 'terminal',
          result: 'blocked',
          reason: 'Risk too high',
        },
      ],
      [edge('high', 'risk', 'high', 'blocked')],
    );
    const { result, path } = await run(graph, {
      risk: { type: 'score', score: 0.9, probabilities: { 0: 0.1, 1: 0.9 } },
    });
    expect(result.finishReason).toBe('blocked');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('high');
    expect(path.find((step) => step.kind === 'score')?.answer).toMatchObject({
      kind: 'score',
      expected: 0.9,
    });
  });

  it('routes a malformed Noul answer to the configured error terminal', async () => {
    const graph = base([noul('validity'), terminal('error')], [edge('invalid', 'validity', 'error', 'error')]);
    const { result, path } = await run(graph, {
      validity: { type: 'noul', noul: 1.4 },
    });
    expect(result.text).toBe('error');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('invalid');
    expect(path.find((step) => step.effect === 'SYSTEM_ONE_PROVIDER_ERROR')).toBeDefined();
  });

  it('routes an out-of-contract Choice confidence to the configured error terminal', async () => {
    const graph = base(
      [
        {
          id: 'choice',
          kind: 'choice',
          prompt: 'Next?',
          enabled: true,
          order: 0,
          options: [{ id: 'yes', description: 'Yes' }],
          sources: [],
        },
        terminal('error'),
      ],
      [edge('invalid', 'choice', 'error', 'error')],
    );
    const { result, path } = await run(graph, {
      choice: { type: 'choice', choice: 'yes', confidence: 1.2 },
    });
    expect(result.text).toBe('error');
    expect(path.find((step) => step.kind === 'route')?.routeId).toBe('invalid');
  });

  it('stops before a later Tool when a terminal route has higher priority', async () => {
    let effects = 0;
    const graph = base(
      [noul('stop'), terminal('done'), { id: 'late', kind: 'tool', toolId: 'late', argumentSource: 'fixed' }],
      [edge('finish', 'stop', 'match', 'done'), edge('later', 'stop', 'match', 'late', 1)],
    );
    const { result, path } = await run(
      graph,
      { stop: { type: 'noul', noul: 0.9 } },
      {
        resolveTools: async () => ({
          late: {
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: () => {
              effects++;
              return 'late';
            },
          },
        }),
      },
    );
    expect(result.text).toBe('done');
    expect(effects).toBe(0);
    expect(path.some((step) => step.nodeId === 'late')).toBe(false);
  });

  it('does not restore a removed preset route during execution', async () => {
    const graph = legacyPreset();
    graph.edges = graph.edges.filter((route) => route.id !== 'choose_blocked');
    const { result } = await run(graph, {
      next_action: { type: 'choice', choice: 'blocked' },
    });
    expect(result.finishReason).toBe('invalid_route');
    expect(result.providerMetadata?.terminal).toMatchObject({
      code: 'DECISION_GRAPH_ROUTE_MISSING:next_action',
    });
  });
});
