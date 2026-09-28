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

  // --- Phase 1: Decision node ("Decision Card") ---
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
  test('parses a valid decision with questions + assembly (multi-source args, confidence route)', () =>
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
  test('retrocompat: a v1 graph with only legacy nodes stays valid', () => expect(DecisionGraphV1Schema.safeParse(base()).success).toBe(true));

  test('retrocompat: a legacy graph mixing group/choice/noul/score/tool/terminal stays valid (Phase 5, nothing breaks)', () => {
    const legacy = {
      version: 1 as const,
      revision: 4,
      entryNodeId: 'triage',
      maxSteps: 32,
      maxProviderCalls: 16,
      nodes: [
        {
          id: 'triage',
          kind: 'group' as const,
          enabled: true,
          order: 0,
          members: [
            { id: 'urgent', kind: 'noul' as const, prompt: 'Urgent?', threshold: 0.8 },
            { id: 'topic', kind: 'choice' as const, prompt: 'Topic?', options: [{ id: 'billing', description: 'Billing' }], sources: [] },
          ],
        },
        {
          id: 'pick',
          kind: 'choice' as const,
          prompt: 'Next?',
          enabled: true,
          order: 1,
          options: [{ id: 'go', description: 'Go' }],
          sources: ['authorized_tools' as const],
        },
        { id: 'gate', kind: 'noul' as const, prompt: 'Safe?', enabled: true, order: 2, threshold: 0.5 },
        {
          id: 'risk',
          kind: 'score' as const,
          prompt: 'Risk?',
          enabled: true,
          order: 3,
          legend: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 1 },
          ],
          ranges: [{ id: 'all', minimum: 0, maximum: 1 }],
        },
        { id: 'run', kind: 'tool' as const, toolId: 'search', argumentSource: 'fixed' as const },
        { id: 'end', kind: 'terminal' as const, result: 'completed' as const },
      ],
      edges: [
        { id: 'triage_urgent', from: 'triage', port: 'urgent:match', to: 'pick', priority: 0, enabled: true },
        { id: 'triage_topic', from: 'triage', port: 'topic:billing', to: 'gate', priority: 1, enabled: true },
        { id: 'pick_tool', from: 'pick', port: 'authorized_tools', to: 'run', priority: 0, enabled: true },
        { id: 'gate_match', from: 'gate', port: 'match', to: 'risk', priority: 0, enabled: true },
        { id: 'risk_all', from: 'risk', port: 'all', to: 'run', priority: 0, enabled: true },
        { id: 'run_ok', from: 'run', port: 'success', to: 'end', priority: 0, enabled: true },
        { id: 'run_err', from: 'run', port: 'error', to: 'end', priority: 1, enabled: true },
      ],
    };
    expect(DecisionGraphV1Schema.safeParse(legacy).success).toBe(true);
  });
});
