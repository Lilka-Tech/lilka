import { describe, expect, test } from 'bun:test';
import { DecisionGraphV1Schema } from '../../../../../../src/server/shared/types/decision-graph';

const issuePaths = (value: unknown) => {
  const result = DecisionGraphV1Schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

// Decision Card v2 (Phase A) — a persisted graph's top level accepts ONLY `decision`
// (entry) + `terminal`. `base()` is the minimal single-decision graph: one decision with a
// single choice question routed to a terminal by a composite `${questionId}:${port}` port.
const base = () => ({
  version: 1 as const,
  revision: 0,
  entryNodeId: 'dec',
  maxSteps: 16,
  maxProviderCalls: 8,
  nodes: [
    {
      id: 'dec',
      kind: 'decision' as const,
      enabled: true,
      order: 0,
      questions: [
        {
          id: 'q',
          kind: 'choice' as const,
          prompt: 'What next?',
          options: [{ id: 'done', description: 'Finish' }],
          sources: [],
        },
      ],
    },
    { id: 'end', kind: 'terminal' as const, result: 'completed' as const },
  ],
  edges: [{ id: 'edge', from: 'dec', port: 'q:done', to: 'end', priority: 0, enabled: true }],
});

describe('DecisionGraphV1 (Phase A — single-decision top level)', () => {
  test('(a) accepts a graph with a decision entry + terminal(s)', () => {
    expect(DecisionGraphV1Schema.safeParse(base()).success).toBe(true);
    const withTwoTerminals = {
      ...base(),
      nodes: [...base().nodes, { id: 'stop', kind: 'terminal' as const, result: 'blocked' as const }],
      edges: [
        { id: 'e_done', from: 'dec', port: 'q:done', to: 'end', priority: 0, enabled: true },
        { id: 'e_stop', from: 'dec', port: 'error', to: 'stop', priority: 1, enabled: true },
      ],
    };
    expect(DecisionGraphV1Schema.safeParse(withTwoTerminals).success).toBe(true);
  });

  test('(b) rejects a top-level choice/noul/score/group/tool node', () => {
    const withTop = (node: Record<string, unknown>) => ({ ...base(), entryNodeId: node.id, nodes: [node, base().nodes[1]], edges: [] });
    expect(
      DecisionGraphV1Schema.safeParse(
        withTop({ id: 'c', kind: 'choice', prompt: 'x', enabled: true, order: 0, options: [{ id: 'o', description: 'O' }], sources: [] }),
      ).success,
    ).toBe(false);
    expect(DecisionGraphV1Schema.safeParse(withTop({ id: 'n', kind: 'noul', prompt: 'x', enabled: true, order: 0, threshold: 0.5 })).success).toBe(false);
    expect(
      DecisionGraphV1Schema.safeParse(
        withTop({
          id: 's',
          kind: 'score',
          prompt: 'x',
          enabled: true,
          order: 0,
          legend: [
            { id: 'lo', label: 'Lo', value: 0 },
            { id: 'hi', label: 'Hi', value: 1 },
          ],
          ranges: [{ id: 'all', minimum: 0, maximum: 1 }],
        }),
      ).success,
    ).toBe(false);
    expect(
      DecisionGraphV1Schema.safeParse(
        withTop({ id: 'g', kind: 'group', enabled: true, order: 0, members: [{ id: 'm', kind: 'noul', prompt: 'x', threshold: 0.5 }] }),
      ).success,
    ).toBe(false);
    expect(DecisionGraphV1Schema.safeParse(withTop({ id: 't', kind: 'tool', toolId: 'search', argumentSource: 'fixed' })).success).toBe(false);
  });

  test('permits an empty editable graph', () =>
    expect(DecisionGraphV1Schema.safeParse({ ...base(), entryNodeId: null, nodes: [], edges: [] }).success).toBe(true));
  test('reports duplicate node IDs', () => expect(issuePaths({ ...base(), nodes: [...base().nodes, base().nodes[0]] })).toContain('nodes.2.id'));
  test('reports duplicate edge IDs', () => expect(issuePaths({ ...base(), edges: [...base().edges, base().edges[0]] })).toContain('edges.1.id'));
  test('reports a missing source', () => expect(issuePaths({ ...base(), edges: [{ ...base().edges[0], from: 'missing' }] })).toContain('edges.0.from'));
  test('reports a missing target', () => expect(issuePaths({ ...base(), edges: [{ ...base().edges[0], to: 'missing' }] })).toContain('edges.0.to'));
  test('(e) reports an unavailable entry (points to a missing node)', () => expect(issuePaths({ ...base(), entryNodeId: 'missing' })).toContain('entryNodeId'));
  test('rejects an unbounded step budget', () => expect(issuePaths({ ...base(), maxSteps: 0 })).toContain('maxSteps'));
  test('(d) a terminal has no outgoing edges (edges only leave the decision)', () =>
    expect(issuePaths({ ...base(), edges: [{ id: 'bad', from: 'end', port: 'anything', to: 'dec', priority: 0, enabled: true }] })).toContain('edges.0.from'));
  test('accepts a bounded cycle back to the decision', () =>
    expect(
      DecisionGraphV1Schema.safeParse({
        ...base(),
        edges: [{ id: 'repeat', from: 'dec', port: 'q:done', to: 'dec', priority: 0, enabled: true }],
      }).success,
    ).toBe(true));

  // --- (c) Decision keeps all v1 features (questions with sources, assembly, ports) ---
  const decisionBase = () => ({
    version: 1 as const,
    revision: 0,
    entryNodeId: 'dec',
    maxSteps: 16,
    maxProviderCalls: 8,
    nodes: [
      {
        id: 'dec',
        kind: 'decision' as const,
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'q_tool',
            kind: 'choice' as const,
            prompt: 'Which tool?',
            options: [{ id: 'opt', description: 'Option' }],
            sources: ['authorized_tools' as const],
          },
          {
            id: 'q_score',
            kind: 'score' as const,
            prompt: 'How confident?',
            legend: [
              { id: 'low', label: 'Low', value: 0 },
              { id: 'high', label: 'High', value: 1 },
            ],
            ranges: [{ id: 'all', minimum: 0, maximum: 1 }],
          },
          { id: 'q_noul', kind: 'noul' as const, prompt: 'Urgent?', threshold: 0.8 },
        ],
        assembly: {
          toolPlans: [
            {
              id: 'plan_a',
              toolRef: { kind: 'fromQuestion' as const, questionId: 'q_tool' },
              arguments: {
                query: { kind: 'fromQuestionChoice' as const, questionId: 'q_tool' },
                weight: { kind: 'fromQuestionScore' as const, questionId: 'q_score' },
                fixed: { kind: 'fixed' as const, value: 'x' },
                prior: { kind: 'fromPriorResult' as const },
              },
              when: [{ questionId: 'q_noul', kind: 'noulAtLeast' as const, threshold: 0.5 }],
            },
          ],
          routes: [{ id: 'auto', when: [{ questionId: 'q_score', kind: 'confidenceAtLeast' as const, threshold: 0.9 }], to: 'end' }],
        },
      },
      { id: 'end', kind: 'terminal' as const, result: 'completed' as const },
    ],
    edges: [
      { id: 'r_auto', from: 'dec', port: 'route:auto', to: 'end', priority: 0, enabled: true },
      { id: 'p_ok', from: 'dec', port: 'plan:plan_a:success', to: 'end', priority: 1, enabled: true },
    ],
  });
  test('(c) parses a valid decision with questions + sources + assembly (multi-source args, confidence route)', () =>
    expect(DecisionGraphV1Schema.safeParse(decisionBase()).success).toBe(true));
  test('accepts decision node-level error/abstain and plan ports', () => {
    const graph = decisionBase();
    graph.edges = [
      { id: 'e_err', from: 'dec', port: 'error', to: 'end', priority: 0, enabled: true },
      { id: 'e_abs', from: 'dec', port: 'abstain', to: 'end', priority: 1, enabled: true },
      { id: 'e_plan', from: 'dec', port: 'plan:plan_a', to: 'end', priority: 2, enabled: true },
      { id: 'e_planerr', from: 'dec', port: 'plan:plan_a:error', to: 'end', priority: 3, enabled: true },
    ];
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
  });
  test('a decision without assembly parses and exposes composite question ports', () => {
    const graph = {
      ...decisionBase(),
      nodes: [{ ...decisionBase().nodes[0], assembly: undefined }, decisionBase().nodes[1]],
      edges: [
        { id: 'q1', from: 'dec', port: 'q_tool:opt', to: 'end', priority: 0, enabled: true },
        { id: 'q2', from: 'dec', port: 'q_score:all', to: 'end', priority: 1, enabled: true },
        { id: 'q3', from: 'dec', port: 'q_noul:match', to: 'end', priority: 2, enabled: true },
      ],
    };
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
  });
  test('rejects an unknown composite question port on a decision edge', () => {
    const graph = {
      ...decisionBase(),
      nodes: [{ ...decisionBase().nodes[0], assembly: undefined }, decisionBase().nodes[1]],
      edges: [{ id: 'bad', from: 'dec', port: 'q_tool:banana', to: 'end', priority: 0, enabled: true }],
    };
    expect(issuePaths(graph)).toContain('edges.0.port');
  });
  test('rejects a route port not backed by a declared route', () =>
    expect(issuePaths({ ...decisionBase(), edges: [{ id: 'bad', from: 'dec', port: 'route:ghost', to: 'end', priority: 0, enabled: true }] })).toContain(
      'edges.0.port',
    ));
  test('rejects a Condition referencing an unknown question', () => {
    const graph = decisionBase();
    graph.nodes[0].assembly.routes[0].when[0].questionId = 'ghost';
    expect(issuePaths(graph)).toContain('nodes.0.assembly.routes.0.when.0');
  });
  test('rejects a scoreAtLeast condition on a noul question (type mismatch)', () => {
    const graph = decisionBase();
    graph.nodes[0].assembly.routes = [{ id: 'r', when: [{ questionId: 'q_noul', kind: 'scoreAtLeast', level: 1 }], to: 'end' }];
    graph.edges = [{ id: 'r_auto', from: 'dec', port: 'route:r', to: 'end', priority: 0, enabled: true }];
    expect(issuePaths(graph)).toContain('nodes.0.assembly.routes.0.when.0');
  });
  test('rejects a choiceIs condition referencing an unknown option', () => {
    const graph = decisionBase();
    graph.nodes[0].assembly.routes = [{ id: 'r', when: [{ questionId: 'q_tool', kind: 'choiceIs', optionId: 'ghost' }], to: 'end' }];
    graph.edges = [{ id: 'r_auto', from: 'dec', port: 'route:r', to: 'end', priority: 0, enabled: true }];
    expect(issuePaths(graph)).toContain('nodes.0.assembly.routes.0.when.0');
  });
  test('rejects an ArgSource fromQuestionChoice referencing a non-choice question', () => {
    const graph = decisionBase();
    graph.nodes[0].assembly.toolPlans[0].arguments.query = { kind: 'fromQuestionChoice', questionId: 'q_noul' };
    expect(issuePaths(graph)).toContain('nodes.0.assembly.toolPlans.0.arguments.query');
  });
  test('rejects a fromQuestion toolRef pointing at a choice without authorized_tools', () => {
    const graph = decisionBase();
    graph.nodes[0].questions[0].sources = [];
    expect(issuePaths(graph)).toContain('nodes.0.assembly.toolPlans.0.toolRef.questionId');
  });
  test('rejects duplicate question ids', () => {
    const graph = decisionBase();
    graph.nodes[0].questions[2].id = 'q_tool';
    expect(issuePaths(graph)).toContain('nodes.0.questions.2.id');
  });
  test('rejects duplicate tool plan ids and route ids', () => {
    const dup = decisionBase();
    dup.nodes[0].assembly.toolPlans = [dup.nodes[0].assembly.toolPlans[0], { ...dup.nodes[0].assembly.toolPlans[0] }];
    expect(issuePaths(dup)).toContain('nodes.0.assembly.toolPlans.1.id');
    const dupR = decisionBase();
    dupR.nodes[0].assembly.routes = [dupR.nodes[0].assembly.routes[0], { ...dupR.nodes[0].assembly.routes[0] }];
    expect(issuePaths(dupR)).toContain('nodes.0.assembly.routes.1.id');
  });
  test('rejects a decision with zero questions', () => {
    const graph = decisionBase();
    graph.nodes[0].questions = [];
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(false);
  });
  test('rejects a score question with too many legend levels (typed transport bound)', () => {
    const graph = decisionBase();
    graph.nodes[0].questions[1].legend = Array.from({ length: 11 }, (_, index) => ({ id: `l-${index}`, label: `L${index}`, value: index }));
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(false);
  });
});
