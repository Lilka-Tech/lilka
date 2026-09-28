import { describe, expect, test } from 'bun:test';
import { routeDecisionGraph } from '@/server/lilka/messages/domain/services/decision-graph-router';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

// Decision Card v2 (Phase A) — the SHIPPED preset is now single-decision, so it no longer
// exercises the router's legacy choice/tool paths. Those paths stay DORMANT (the router code is
// untouched) and still route legacy in-memory graphs. `legacyActionGraph()` reproduces the
// pre-Phase-A "next_action" preset as a raw fixture (not schema-validated — the top-level schema
// now rejects these kinds) so the router's legacy behavior remains covered.
const legacyActionGraph = (): DecisionGraphV1 =>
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
      { id: 'return_default', kind: 'terminal', result: 'completed', selectedCandidate: 'default_response' },
      { id: 'return_result', kind: 'terminal', result: 'completed', selectedCandidate: 'prior_result' },
      { id: 'blocked', kind: 'terminal', result: 'blocked' },
    ],
    edges: [
      { id: 'choose_tool', from: 'next_action', port: 'authorized_tools', to: 'arguments', priority: 0, enabled: true },
      { id: 'choose_default', from: 'next_action', port: 'default_responses', to: 'return_default', priority: 1, enabled: true },
      { id: 'choose_result', from: 'next_action', port: 'prior_results', to: 'return_result', priority: 2, enabled: true },
      { id: 'choose_blocked', from: 'next_action', port: 'blocked', to: 'blocked', priority: 3, enabled: true },
      { id: 'next_action_error', from: 'next_action', port: 'error', to: 'blocked', priority: 4, enabled: true },
      { id: 'next_action_abstain', from: 'next_action', port: 'abstain', to: 'blocked', priority: 5, enabled: true },
      { id: 'arguments_ready', from: 'arguments', port: 'selected', to: 'invoke_tool', priority: 0, enabled: true },
      { id: 'repeat_after_tool', from: 'invoke_tool', port: 'success', to: 'next_action', priority: 0, enabled: true },
      { id: 'repeat_after_error', from: 'invoke_tool', port: 'error', to: 'next_action', priority: 1, enabled: true },
    ],
    defaultResponses: [],
  }) as DecisionGraphV1;
const preset = legacyActionGraph;
const noulGraph = (): DecisionGraphV1 => ({
  version: 1,
  revision: 1,
  entryNodeId: 'first',
  maxSteps: 8,
  maxProviderCalls: 8,
  nodes: [
    {
      id: 'first',
      kind: 'noul',
      prompt: 'A?',
      enabled: true,
      order: 0,
      threshold: 0.8,
    },
    {
      id: 'second',
      kind: 'noul',
      prompt: 'B?',
      enabled: true,
      order: 1,
      threshold: 0.8,
    },
    { id: 'tool', kind: 'tool', toolId: 'memory', argumentSource: 'fixed' },
    { id: 'end', kind: 'terminal', result: 'completed' },
  ],
  edges: [
    {
      id: 'later',
      from: 'first',
      port: 'match',
      to: 'tool',
      priority: 2,
      enabled: true,
    },
    {
      id: 'earlier',
      from: 'second',
      port: 'match',
      to: 'tool',
      priority: 1,
      enabled: true,
    },
  ],
});

describe('decision graph routes', () => {
  test('resolves a static Choice option', () =>
    expect(
      routeDecisionGraph(preset(), [
        {
          nodeId: 'next_action',
          answer: { kind: 'choice', selectedId: 'blocked' },
        },
      ]).map((route) => route.edge.id),
    ).toEqual(['choose_blocked']));
  test('resolves authorized Tool candidates by explicit dynamic source', () =>
    expect(
      routeDecisionGraph(preset(), [
        {
          nodeId: 'next_action',
          answer: { kind: 'choice', selectedId: 'tool:read' },
        },
      ]).map((route) => route.edge.id),
    ).toEqual(['choose_tool']));
  test('resolves default and prior-result candidates', () => {
    expect(
      routeDecisionGraph(preset(), [
        {
          nodeId: 'next_action',
          answer: { kind: 'choice', selectedId: 'default:greeting' },
        },
      ]).map((route) => route.edge.id),
    ).toEqual(['choose_default']);
    expect(
      routeDecisionGraph(preset(), [
        {
          nodeId: 'next_action',
          answer: { kind: 'choice', selectedId: 'result:call' },
        },
      ]).map((route) => route.edge.id),
    ).toEqual(['choose_result']);
  });
  test("routes an item: selection through the aggregated 'prior_result_items' port (dynamicPort mapping)", () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 1,
      entryNodeId: 'pick',
      maxSteps: 4,
      maxProviderCalls: 2,
      nodes: [
        {
          id: 'pick',
          kind: 'choice',
          prompt: 'Pick one?',
          enabled: true,
          order: 0,
          options: [],
          sources: ['prior_result_items'],
        },
        {
          id: 'deliver',
          kind: 'terminal',
          result: 'completed',
          selectedCandidate: 'prior_result_item',
        },
      ],
      edges: [
        {
          id: 'pick_item',
          from: 'pick',
          port: 'prior_result_items',
          to: 'deliver',
          priority: 0,
          enabled: true,
        },
      ],
    };
    expect(routeDecisionGraph(graph, [{ nodeId: 'pick', answer: { kind: 'choice', selectedId: 'item:tc:0' } }]).map((route) => route.edge.id)).toEqual([
      'pick_item',
    ]);
  });
  test('routes a specific item:<...> selection through a specific item: port (Phase 4)', () => {
    // Two edges: one wired to the SPECIFIC per-item port `item:tc:0`, one wired to the AGGREGATE
    // `prior_result_items` port. Selecting `item:tc:0` matches BOTH (choicePorts yields
    // [selectedId, 'prior_result_items']); selecting a different item matches ONLY the aggregate.
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 1,
      entryNodeId: 'pick',
      maxSteps: 4,
      maxProviderCalls: 2,
      nodes: [
        {
          id: 'pick',
          kind: 'choice',
          prompt: 'Pick one?',
          enabled: true,
          order: 0,
          options: [],
          sources: ['prior_result_items'],
        },
        {
          id: 'specific',
          kind: 'terminal',
          result: 'completed',
          selectedCandidate: 'prior_result_item',
        },
        {
          id: 'aggregate',
          kind: 'terminal',
          result: 'completed',
          selectedCandidate: 'prior_result_item',
        },
      ],
      edges: [
        {
          id: 'to_specific',
          from: 'pick',
          port: 'item:tc:0',
          to: 'specific',
          priority: 0,
          enabled: true,
        },
        {
          id: 'to_aggregate',
          from: 'pick',
          port: 'prior_result_items',
          to: 'aggregate',
          priority: 1,
          enabled: true,
        },
      ],
    };
    // Selecting item:tc:0 matches the specific port (and the aggregate); the specific route wins on
    // priority and, being a terminal target, stops the aggregate route.
    expect(routeDecisionGraph(graph, [{ nodeId: 'pick', answer: { kind: 'choice', selectedId: 'item:tc:0' } }]).map((route) => route.edge.id)).toEqual([
      'to_specific',
    ]);
    // Selecting a DIFFERENT item matches ONLY the aggregate port; the specific port does not match.
    expect(routeDecisionGraph(graph, [{ nodeId: 'pick', answer: { kind: 'choice', selectedId: 'item:tc:1' } }]).map((route) => route.edge.id)).toEqual([
      'to_aggregate',
    ]);
  });
  test('orders multiple true Noul routes by priority', () =>
    expect(
      routeDecisionGraph(noulGraph(), [
        { nodeId: 'first', answer: { kind: 'noul', probabilityTrue: 0.9 } },
        { nodeId: 'second', answer: { kind: 'noul', probabilityTrue: 0.95 } },
      ]).map((route) => route.edge.id),
    ).toEqual(['earlier', 'later']));
  test('stops later routes at terminal', () => {
    const graph = noulGraph();
    graph.edges.push({
      id: 'terminal',
      from: 'second',
      port: 'match',
      to: 'end',
      priority: 0,
      enabled: true,
    });
    expect(
      routeDecisionGraph(graph, [
        { nodeId: 'first', answer: { kind: 'noul', probabilityTrue: 0.9 } },
        { nodeId: 'second', answer: { kind: 'noul', probabilityTrue: 0.9 } },
      ]).map((route) => route.edge.id),
    ).toEqual(['terminal']);
  });
  test('chooses Score range', () => {
    const graph = noulGraph();
    graph.nodes[0] = {
      id: 'first',
      kind: 'score',
      prompt: 'Risk?',
      enabled: true,
      order: 0,
      legend: [
        { id: 'low', label: 'Low', value: 0 },
        { id: 'high', label: 'High', value: 1 },
      ],
      ranges: [
        { id: 'low', minimum: 0, maximum: 0.5 },
        { id: 'high', minimum: 0.51, maximum: 1 },
      ],
    };
    graph.edges[0] = {
      id: 'high',
      from: 'first',
      port: 'high',
      to: 'tool',
      priority: 0,
      enabled: true,
    };
    expect(
      routeDecisionGraph(graph, [
        {
          nodeId: 'first',
          answer: {
            kind: 'score',
            expected: 0.8,
            probabilities: { 0: 0.2, 1: 0.8 },
          },
        },
      ]).map((route) => route.edge.id),
    ).toEqual(['high']);
  });
  test('fails visibly when route is removed', () => {
    const graph = preset();
    graph.edges = graph.edges.filter((edge) => edge.id !== 'repeat_after_tool');
    expect(() => routeDecisionGraph(graph, [{ nodeId: 'invoke_tool', answer: { kind: 'tool_success' } }])).toThrow('DECISION_GRAPH_ROUTE_MISSING:invoke_tool');
  });
  test('uses configured error route', () =>
    expect(routeDecisionGraph(preset(), [{ nodeId: 'invoke_tool', answer: { kind: 'tool_error' } }]).map((route) => route.edge.id)).toEqual([
      'repeat_after_error',
    ]));
  test('routes the next_action error answer to the blocked terminal', () =>
    expect(routeDecisionGraph(preset(), [{ nodeId: 'next_action', answer: { kind: 'error' } }]).map((route) => route.edge.id)).toEqual(['next_action_error']));
  test('fails visibly when an answer has no route', () => {
    const graph = preset();
    const withoutErrorRoute = {
      ...graph,
      edges: graph.edges.filter((edge) => edge.id !== 'next_action_error'),
    };
    expect(() => routeDecisionGraph(withoutErrorRoute, [{ nodeId: 'next_action', answer: { kind: 'error' } }])).toThrow(
      'DECISION_GRAPH_ROUTE_MISSING:next_action',
    );
  });

  // --- Phase 5: single-call group routes by composite memberId:port ---
  const groupGraph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 1,
    entryNodeId: 'triage',
    maxSteps: 8,
    maxProviderCalls: 8,
    nodes: [
      {
        id: 'triage',
        kind: 'group',
        enabled: true,
        order: 0,
        members: [
          { id: 'urgent', kind: 'noul', prompt: 'Urgent?', threshold: 0.8 },
          {
            id: 'topic',
            kind: 'choice',
            prompt: 'Topic?',
            options: [
              { id: 'billing', description: 'Billing' },
              { id: 'tech', description: 'Tech' },
            ],
            sources: [],
          },
          {
            id: 'risk',
            kind: 'score',
            prompt: 'Risk?',
            legend: [
              { id: 'low', label: 'Low', value: 0 },
              { id: 'high', label: 'High', value: 1 },
            ],
            ranges: [
              { id: 'lo', minimum: 0, maximum: 0.5 },
              { id: 'hi', minimum: 0.500001, maximum: 1 },
            ],
          },
        ],
      },
      // Non-terminal sinks so ALL composite routes are produced without a terminal cut.
      {
        id: 'a',
        kind: 'noul',
        prompt: 'A?',
        enabled: true,
        order: 0,
        threshold: 0.8,
      },
      {
        id: 'b',
        kind: 'noul',
        prompt: 'B?',
        enabled: true,
        order: 1,
        threshold: 0.8,
      },
      { id: 'c', kind: 'terminal', result: 'blocked' },
    ],
    edges: [
      {
        id: 'urgent_yes',
        from: 'triage',
        port: 'urgent:match',
        to: 'a',
        priority: 2,
        enabled: true,
      },
      {
        id: 'topic_billing',
        from: 'triage',
        port: 'topic:billing',
        to: 'b',
        priority: 3,
        enabled: true,
      },
      {
        id: 'risk_hi',
        from: 'triage',
        port: 'risk:hi',
        to: 'c',
        priority: 4,
        enabled: true,
      },
      {
        id: 'group_error',
        from: 'triage',
        port: 'error',
        to: 'c',
        priority: 5,
        enabled: true,
      },
      {
        id: 'group_abstain',
        from: 'triage',
        port: 'abstain',
        to: 'c',
        priority: 6,
        enabled: true,
      },
    ],
  });
  test('group signals generate composite memberId:port routes for each member', () =>
    expect(
      routeDecisionGraph(groupGraph(), [
        {
          nodeId: 'triage',
          memberId: 'urgent',
          answer: { kind: 'noul', probabilityTrue: 0.9 },
        },
        {
          nodeId: 'triage',
          memberId: 'topic',
          answer: { kind: 'choice', selectedId: 'billing' },
        },
        {
          nodeId: 'triage',
          memberId: 'risk',
          answer: {
            kind: 'score',
            expected: 0.9,
            probabilities: { 0: 0.1, 1: 0.9 },
          },
        },
      ]).map((route) => route.edge.id),
    ).toEqual(['urgent_yes', 'topic_billing', 'risk_hi']));
  test('a group route to a terminal cuts later member routes by priority', () => {
    const graph = groupGraph();
    // Point the highest-priority member (urgent) at the terminal `c` so it cuts the rest.
    graph.edges = graph.edges.map((edge) => (edge.id === 'urgent_yes' ? { ...edge, to: 'c', priority: 0 } : edge));
    expect(
      routeDecisionGraph(graph, [
        {
          nodeId: 'triage',
          memberId: 'urgent',
          answer: { kind: 'noul', probabilityTrue: 0.9 },
        },
        {
          nodeId: 'triage',
          memberId: 'topic',
          answer: { kind: 'choice', selectedId: 'billing' },
        },
      ]).map((route) => route.edge.id),
    ).toEqual(['urgent_yes']);
  });
  test('a member abstain routes its composite abstain port, not the group-level abstain', () => {
    const graph = groupGraph();
    graph.edges.push({
      id: 'urgent_abstain',
      from: 'triage',
      port: 'urgent:abstain',
      to: 'c',
      priority: 1,
      enabled: true,
    });
    expect(routeDecisionGraph(graph, [{ nodeId: 'triage', memberId: 'urgent', answer: { kind: 'abstain' } }]).map((route) => route.edge.id)).toEqual([
      'urgent_abstain',
    ]);
  });
  test('a group-level error (no memberId) routes the group error port', () =>
    expect(routeDecisionGraph(groupGraph(), [{ nodeId: 'triage', answer: { kind: 'error' } }]).map((route) => route.edge.id)).toEqual(['group_error']));
});

// --- Phase 3: decision fan-out — winning route + tool plan effects, routed by precedence ---
describe('decision graph fan-out', () => {
  // A decision with an assembly declaring routes AND tool plans, wired to distinct sinks.
  const assemblyGraph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 1,
    entryNodeId: 'decide',
    maxSteps: 8,
    maxProviderCalls: 4,
    nodes: [
      {
        id: 'decide',
        kind: 'decision',
        enabled: true,
        order: 0,
        questions: [
          { id: 'urgent', kind: 'noul', prompt: 'Urgent?', threshold: 0.8 },
          {
            id: 'pick',
            kind: 'choice',
            prompt: 'Which tool?',
            options: [],
            sources: ['authorized_tools'],
          },
        ],
        assembly: {
          routes: [
            { id: 'escalate', when: [{ questionId: 'urgent', kind: 'noulAtLeast', threshold: 0.9 }], to: 'escalateEnd' },
            { id: 'auto', when: [{ questionId: 'urgent', kind: 'noulAtLeast', threshold: 0 }], to: 'autoEnd' },
          ],
          toolPlans: [{ id: 'ship', toolRef: { kind: 'fromQuestion', questionId: 'pick' }, arguments: {} }],
        },
      },
      { id: 'autoEnd', kind: 'terminal', result: 'completed' },
      { id: 'escalateEnd', kind: 'terminal', result: 'blocked' },
      { id: 'afterShip', kind: 'noul', prompt: 'More?', enabled: true, order: 1, threshold: 0.5 },
      { id: 'afterShipError', kind: 'noul', prompt: 'Retry?', enabled: true, order: 2, threshold: 0.5 },
      { id: 'nodeError', kind: 'terminal', result: 'blocked' },
    ],
    edges: [
      { id: 'to_auto', from: 'decide', port: 'route:auto', to: 'autoEnd', priority: 5, enabled: true },
      { id: 'to_escalate', from: 'decide', port: 'route:escalate', to: 'escalateEnd', priority: 5, enabled: true },
      { id: 'ship_ok', from: 'decide', port: 'plan:ship:success', to: 'afterShip', priority: 1, enabled: true },
      { id: 'ship_err', from: 'decide', port: 'plan:ship:error', to: 'afterShipError', priority: 1, enabled: true },
      { id: 'decide_error', from: 'decide', port: 'error', to: 'nodeError', priority: 9, enabled: true },
      { id: 'decide_abstain', from: 'decide', port: 'abstain', to: 'nodeError', priority: 9, enabled: true },
    ],
  });

  test('routes the winning assembly route through its route:<id> port', () =>
    expect(
      routeDecisionGraph(assemblyGraph(), [{ nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'route', routeId: 'auto' } }]).map(
        (route) => route.edge.id,
      ),
    ).toEqual(['to_auto']));

  test('routes an executed tool plan success through plan:<id>:success', () =>
    expect(
      routeDecisionGraph(assemblyGraph(), [{ nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'plan', planId: 'ship', ok: true } }]).map(
        (route) => route.edge.id,
      ),
    ).toEqual(['ship_ok']));

  test('routes a failed tool plan through plan:<id>:error', () =>
    expect(
      routeDecisionGraph(assemblyGraph(), [{ nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'plan', planId: 'ship', ok: false } }]).map(
        (route) => route.edge.id,
      ),
    ).toEqual(['ship_err']));

  test('routes a decision-level error/abstain through the node-level ports', () => {
    expect(routeDecisionGraph(assemblyGraph(), [{ nodeId: 'decide', answer: { kind: 'error' } }]).map((route) => route.edge.id)).toEqual(['decide_error']);
    expect(routeDecisionGraph(assemblyGraph(), [{ nodeId: 'decide', answer: { kind: 'abstain' } }]).map((route) => route.edge.id)).toEqual(['decide_abstain']);
  });

  test('terminal-cut: a winning route to a terminal cuts a later plan effect by precedence', () => {
    // The route (priority 1) targets a terminal (autoEnd) and precedes the plan effect
    // (priority 2), so the terminal cut drops the plan route.
    const graph = assemblyGraph();
    graph.edges = graph.edges.map((edge) => (edge.id === 'to_auto' ? { ...edge, priority: 1 } : edge.id === 'ship_ok' ? { ...edge, priority: 2 } : edge));
    expect(
      routeDecisionGraph(graph, [
        { nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'route', routeId: 'auto' } },
        { nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'plan', planId: 'ship', ok: true } },
      ]).map((route) => route.edge.id),
    ).toEqual(['to_auto']);
  });

  test('fans out BOTH a non-terminal route and a plan effect (no cut) ordered by priority', () => {
    // Point the winning route at a NON-terminal (afterShip) so nothing cuts; both signals route.
    const graph = assemblyGraph();
    graph.edges = graph.edges.map((edge) => (edge.id === 'to_auto' ? { ...edge, to: 'afterShip', priority: 3 } : edge));
    expect(
      routeDecisionGraph(graph, [
        { nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'route', routeId: 'auto' } },
        { nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'plan', planId: 'ship', ok: true } },
      ]).map((route) => route.edge.id),
    ).toEqual(['ship_ok', 'to_auto']);
  });

  test('fails visibly (ROUTE_MISSING) when a route port is not wired', () => {
    const graph = assemblyGraph();
    graph.edges = graph.edges.filter((edge) => edge.id !== 'to_auto');
    expect(() => routeDecisionGraph(graph, [{ nodeId: 'decide', answer: { kind: 'abstain' }, decision: { kind: 'route', routeId: 'auto' } }])).toThrow(
      'DECISION_GRAPH_ROUTE_MISSING:decide',
    );
  });

  // --- Decision WITHOUT assembly behaves like a group: composite ${questionId}:${port} ---
  const compositeGraph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 1,
    entryNodeId: 'decide',
    maxSteps: 8,
    maxProviderCalls: 4,
    nodes: [
      {
        id: 'decide',
        kind: 'decision',
        enabled: true,
        order: 0,
        questions: [
          { id: 'urgent', kind: 'noul', prompt: 'Urgent?', threshold: 0.8 },
          {
            id: 'topic',
            kind: 'choice',
            prompt: 'Topic?',
            options: [
              { id: 'billing', description: 'Billing' },
              { id: 'tech', description: 'Tech' },
            ],
            sources: [],
          },
        ],
      },
      { id: 'a', kind: 'noul', prompt: 'A?', enabled: true, order: 0, threshold: 0.5 },
      { id: 'b', kind: 'noul', prompt: 'B?', enabled: true, order: 1, threshold: 0.5 },
    ],
    edges: [
      { id: 'urgent_yes', from: 'decide', port: 'urgent:match', to: 'a', priority: 1, enabled: true },
      { id: 'topic_billing', from: 'decide', port: 'topic:billing', to: 'b', priority: 2, enabled: true },
    ],
  });

  test('an assembly-less decision routes composite questionId:port (group-like migration path)', () =>
    expect(
      routeDecisionGraph(compositeGraph(), [
        { nodeId: 'decide', memberId: 'urgent', answer: { kind: 'noul', probabilityTrue: 0.9 } },
        { nodeId: 'decide', memberId: 'topic', answer: { kind: 'choice', selectedId: 'billing' } },
      ]).map((route) => route.edge.id),
    ).toEqual(['urgent_yes', 'topic_billing']));
});
