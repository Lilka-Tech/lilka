import { describe, expect, test } from 'bun:test';
import { DecisionGraphV1Schema } from '../../../../../../src/server/shared/types/decision-graph';

const base = () => ({
  version: 1 as const,
  revision: 0,
  entryNodeId: 'choice',
  maxSteps: 16,
  maxProviderCalls: 8,
  nodes: [
    {
      id: 'choice',
      kind: 'choice' as const,
      prompt: 'What next?',
      enabled: true,
      order: 0,
      options: [{ id: 'done', description: 'Finish' }],
      sources: [],
    },
    { id: 'end', kind: 'terminal' as const, result: 'completed' as const },
  ],
  edges: [
    {
      id: 'edge',
      from: 'choice',
      port: 'done',
      to: 'end',
      priority: 0,
      enabled: true,
    },
  ],
});
const issuePaths = (value: unknown) => {
  const result = DecisionGraphV1Schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('DecisionGraphV1', () => {
  test('accepts only Score legend sizes supported by the current typed transport', () => {
    const graphWithLevels = (count: number) => ({
      ...base(),
      entryNodeId: 'score',
      nodes: [
        {
          id: 'score',
          kind: 'score' as const,
          prompt: 'Risk?',
          enabled: true,
          order: 0,
          legend: Array.from({ length: count }, (_, index) => ({
            id: `level-${index}`,
            label: `Level ${index}`,
            value: index,
          })),
          ranges: [{ id: 'all', minimum: 0, maximum: 10 }],
        },
      ],
      edges: [],
    });
    expect(DecisionGraphV1Schema.safeParse(graphWithLevels(1)).success).toBe(false);
    expect(DecisionGraphV1Schema.safeParse(graphWithLevels(2)).success).toBe(true);
    expect(DecisionGraphV1Schema.safeParse(graphWithLevels(10)).success).toBe(true);
    expect(DecisionGraphV1Schema.safeParse(graphWithLevels(11)).success).toBe(false);
  });
  test('parses a typed Choice graph', () => expect(DecisionGraphV1Schema.safeParse(base()).success).toBe(true));
  test('permits an empty editable graph', () =>
    expect(
      DecisionGraphV1Schema.safeParse({
        ...base(),
        entryNodeId: null,
        nodes: [],
        edges: [],
      }).success,
    ).toBe(true));
  test('reports duplicate node IDs', () => expect(issuePaths({ ...base(), nodes: [...base().nodes, base().nodes[0]] })).toContain('nodes.2.id'));
  test('reports duplicate edge IDs', () => expect(issuePaths({ ...base(), edges: [...base().edges, base().edges[0]] })).toContain('edges.1.id'));
  test('reports a missing source', () =>
    expect(
      issuePaths({
        ...base(),
        edges: [{ ...base().edges[0], from: 'missing' }],
      }),
    ).toContain('edges.0.from'));
  test('reports a missing target', () => expect(issuePaths({ ...base(), edges: [{ ...base().edges[0], to: 'missing' }] })).toContain('edges.0.to'));
  test('rejects unsupported Tool result ports at the edge field (CSOL-15)', () => {
    const graph = {
      ...base(),
      nodes: [
        ...base().nodes,
        {
          id: 'effect',
          kind: 'tool',
          toolId: 'safe_search',
          argumentSource: 'fixed',
        },
      ],
      edges: [
        {
          id: 'bad',
          from: 'effect',
          port: 'banana',
          to: 'end',
          priority: 0,
          enabled: true,
        },
      ],
    };
    expect(issuePaths(graph)).toContain('edges.0.port');
    expect(
      DecisionGraphV1Schema.safeParse({
        ...graph,
        edges: [{ ...graph.edges[0], port: 'success' }],
      }).success,
    ).toBe(true);
    expect(
      DecisionGraphV1Schema.safeParse({
        ...graph,
        edges: [{ ...graph.edges[0], port: 'error' }],
      }).success,
    ).toBe(true);
  });
  test('reports an unavailable entry', () => expect(issuePaths({ ...base(), entryNodeId: 'missing' })).toContain('entryNodeId'));
  test('reports overlapping Score ranges', () => {
    const score = {
      id: 'score',
      kind: 'score',
      prompt: 'How risky?',
      enabled: true,
      order: 0,
      legend: [
        { id: 'low', label: 'Low', value: 0 },
        { id: 'high', label: 'High', value: 1 },
      ],
      ranges: [
        { id: 'a', minimum: 0, maximum: 0.6 },
        { id: 'b', minimum: 0.5, maximum: 1 },
      ],
    };
    expect(
      issuePaths({
        ...base(),
        entryNodeId: 'score',
        nodes: [score, base().nodes[1]],
        edges: [],
      }),
    ).toContain('nodes.0.ranges.1');
  });
  test('rejects an unbounded step budget', () => expect(issuePaths({ ...base(), maxSteps: 0 })).toContain('maxSteps'));
  test('accepts a specific item:<...> port on a Choice edge (Phase 4)', () => {
    const graph = {
      ...base(),
      nodes: [{ ...base().nodes[0], sources: ['prior_result_items'] }, base().nodes[1]],
      edges: [{ ...base().edges[0], port: 'item:call-1:0' }],
    };
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
    // The aggregate port keeps working too (Phase 1 behavior preserved).
    expect(
      DecisionGraphV1Schema.safeParse({
        ...graph,
        edges: [{ ...graph.edges[0], port: 'prior_result_items' }],
      }).success,
    ).toBe(true);
    // A non-item unknown port is still rejected at the edge field.
    expect(issuePaths({ ...graph, edges: [{ ...graph.edges[0], port: 'banana' }] })).toContain('edges.0.port');
  });
  test('accepts a Tool node with argumentSource prior_result_item (Phase 4, additive enum)', () => {
    const graph = {
      ...base(),
      nodes: [
        ...base().nodes,
        {
          id: 'apply',
          kind: 'tool',
          toolId: 'apply',
          argumentSource: 'prior_result_item',
        },
      ],
      edges: [
        ...base().edges,
        {
          id: 'run',
          from: 'apply',
          port: 'success',
          to: 'end',
          priority: 1,
          enabled: true,
        },
      ],
    };
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
  });
  test('retrocompat: a v1 graph without item: ports or prior_result_item stays valid', () =>
    expect(DecisionGraphV1Schema.safeParse(base()).success).toBe(true));
  test('accepts a bounded cycle', () =>
    expect(
      DecisionGraphV1Schema.safeParse({
        ...base(),
        edges: [
          {
            id: 'repeat',
            from: 'choice',
            port: 'done',
            to: 'choice',
            priority: 0,
            enabled: true,
          },
        ],
      }).success,
    ).toBe(true));

  // --- Phase 5: single-call group node ---
  const groupBase = () => ({
    version: 1 as const,
    revision: 0,
    entryNodeId: 'g',
    maxSteps: 16,
    maxProviderCalls: 8,
    nodes: [
      {
        id: 'g',
        kind: 'group' as const,
        enabled: true,
        order: 0,
        members: [
          {
            id: 'm1',
            kind: 'noul' as const,
            prompt: 'Urgent?',
            threshold: 0.8,
          },
          {
            id: 'm2',
            kind: 'choice' as const,
            prompt: 'Topic?',
            options: [{ id: 'billing', description: 'Billing' }],
            sources: [],
          },
        ],
      },
      { id: 'end', kind: 'terminal' as const, result: 'completed' as const },
    ],
    edges: [
      {
        id: 'e1',
        from: 'g',
        port: 'm1:match',
        to: 'end',
        priority: 0,
        enabled: true,
      },
      {
        id: 'e2',
        from: 'g',
        port: 'm2:billing',
        to: 'end',
        priority: 1,
        enabled: true,
      },
    ],
  });
  test('parses a valid group graph with composite member ports', () => expect(DecisionGraphV1Schema.safeParse(groupBase()).success).toBe(true));
  test('accepts group-level error/abstain ports on group edges', () => {
    const graph = {
      ...groupBase(),
      edges: [
        {
          id: 'ge',
          from: 'g',
          port: 'error',
          to: 'end',
          priority: 0,
          enabled: true,
        },
      ],
    };
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
    expect(
      DecisionGraphV1Schema.safeParse({
        ...graph,
        edges: [{ ...graph.edges[0], port: 'abstain' }],
      }).success,
    ).toBe(true);
  });
  test('rejects an unknown composite member port', () =>
    expect(
      issuePaths({
        ...groupBase(),
        edges: [
          {
            id: 'e1',
            from: 'g',
            port: 'm1:banana',
            to: 'end',
            priority: 0,
            enabled: true,
          },
        ],
      }),
    ).toContain('edges.0.port'));
  test('rejects a composite port whose member does not exist', () =>
    expect(
      issuePaths({
        ...groupBase(),
        edges: [
          {
            id: 'e1',
            from: 'g',
            port: 'ghost:match',
            to: 'end',
            priority: 0,
            enabled: true,
          },
        ],
      }),
    ).toContain('edges.0.port'));
  test('validateGroup rejects duplicate member ids', () => {
    const graph = groupBase();
    graph.nodes[0] = {
      ...graph.nodes[0],
      members: [graph.nodes[0].members[0], { ...graph.nodes[0].members[1], id: 'm1' }],
    };
    expect(issuePaths(graph)).toContain('nodes.0.members.1.id');
  });
  test('validateGroup rejects a choice member that selects dynamic candidates', () => {
    const graph = groupBase();
    graph.nodes[0] = {
      ...graph.nodes[0],
      members: [
        {
          id: 'm2',
          kind: 'choice',
          prompt: 'Topic?',
          options: [{ id: 'billing', description: 'Billing' }],
          sources: ['authorized_tools'],
        },
      ],
    };
    // Also fix edges to reference the surviving member so only the sources issue is asserted.
    graph.edges = [
      {
        id: 'e2',
        from: 'g',
        port: 'm2:billing',
        to: 'end',
        priority: 0,
        enabled: true,
      },
    ];
    expect(issuePaths(graph)).toContain('nodes.0.members.0.sources');
  });
  test('rejects a group with zero members', () => {
    const graph = groupBase();
    graph.nodes[0] = { ...graph.nodes[0], members: [] };
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(false);
  });
  test('retrocompat: a v1 graph without any group node stays valid', () => expect(DecisionGraphV1Schema.safeParse(base()).success).toBe(true));
});
