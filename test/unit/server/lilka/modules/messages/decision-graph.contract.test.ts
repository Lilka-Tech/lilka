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
          legend: Array.from({ length: count }, (_, index) => ({ id: `level-${index}`, label: `Level ${index}`, value: index })),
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
      nodes: [...base().nodes, { id: 'effect', kind: 'tool', toolId: 'safe_search', argumentSource: 'fixed' }],
      edges: [{ id: 'bad', from: 'effect', port: 'banana', to: 'end', priority: 0, enabled: true }],
    };
    expect(issuePaths(graph)).toContain('edges.0.port');
    expect(DecisionGraphV1Schema.safeParse({ ...graph, edges: [{ ...graph.edges[0], port: 'success' }] }).success).toBe(true);
    expect(DecisionGraphV1Schema.safeParse({ ...graph, edges: [{ ...graph.edges[0], port: 'error' }] }).success).toBe(true);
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
});
