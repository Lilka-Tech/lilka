import { describe, expect, test } from 'bun:test';
import { type DecisionGraphNode, type DecisionGraphV1, DecisionGraphV1Schema, groupNodeToDecisionNode } from '@/server/shared/types/decision-graph';

// A group node with one member of EACH type. A choice member always has empty `sources`
// (enforced by validateGroup), so the migration is a direct copy — no assembly needed.
const groupNode = (): Extract<DecisionGraphNode, { kind: 'group' }> => ({
  id: 'triage',
  kind: 'group',
  prompt: 'Triage the request',
  enabled: true,
  order: 3,
  groupId: 'lane-1',
  groupOrder: 2,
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
});

// The full group graph whose edges leave the group by composite `${memberId}:${port}`.
const groupGraph = (): DecisionGraphV1 =>
  DecisionGraphV1Schema.parse({
    version: 1,
    revision: 0,
    entryNodeId: 'triage',
    maxSteps: 16,
    maxProviderCalls: 8,
    nodes: [
      groupNode(),
      { id: 'a', kind: 'noul', prompt: 'A?', enabled: true, order: 0, threshold: 0.5 },
      { id: 'b', kind: 'noul', prompt: 'B?', enabled: true, order: 1, threshold: 0.5 },
      { id: 'end', kind: 'terminal', result: 'completed' },
    ],
    edges: [
      { id: 'urgent_yes', from: 'triage', port: 'urgent:match', to: 'a', priority: 0, enabled: true },
      { id: 'topic_billing', from: 'triage', port: 'topic:billing', to: 'b', priority: 1, enabled: true },
      { id: 'risk_hi', from: 'triage', port: 'risk:hi', to: 'end', priority: 2, enabled: true },
      { id: 'group_error', from: 'triage', port: 'error', to: 'end', priority: 3, enabled: true },
      { id: 'group_abstain', from: 'triage', port: 'abstain', to: 'end', priority: 4, enabled: true },
    ],
  });

describe('groupNodeToDecisionNode (Phase 5 pure migration)', () => {
  test('produces a decision node preserving id, ordering, and presentational fields', () => {
    const decision = groupNodeToDecisionNode(groupNode());
    expect(decision.kind).toBe('decision');
    expect(decision.id).toBe('triage');
    expect(decision.prompt).toBe('Triage the request');
    expect(decision.enabled).toBe(true);
    expect(decision.order).toBe(3);
    expect(decision.groupId).toBe('lane-1');
    expect(decision.groupOrder).toBe(2);
    // No assembly is synthesized — a migrated group is a decision WITHOUT assembly.
    expect(decision.assembly).toBeUndefined();
  });

  test('preserves member ids as question ids and every per-type field', () => {
    const decision = groupNodeToDecisionNode(groupNode());
    expect(decision.questions.map((question) => question.id)).toEqual(['urgent', 'topic', 'risk']);

    const [urgent, topic, risk] = decision.questions;
    expect(urgent).toEqual({ id: 'urgent', kind: 'noul', prompt: 'Urgent?', threshold: 0.8 });
    expect(topic).toEqual({
      id: 'topic',
      kind: 'choice',
      prompt: 'Topic?',
      options: [
        { id: 'billing', description: 'Billing' },
        { id: 'tech', description: 'Tech' },
      ],
      sources: [],
    });
    expect(risk).toEqual({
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
    });
  });

  test('the migrated node is a valid DecisionGraphV1 whose composite ports match the group edges', () => {
    const original = groupGraph();
    // Swap ONLY the node kind; keep the SAME edges (which route by composite ports).
    const migrated: DecisionGraphV1 = {
      ...original,
      nodes: original.nodes.map((node) => (node.kind === 'group' ? groupNodeToDecisionNode(node) : node)),
    };
    const result = DecisionGraphV1Schema.safeParse(migrated);
    expect(result.success).toBe(true);
    // Every composite `${memberId}:${port}` edge that was valid on the group is still valid
    // on the decision (schema accepted the graph without rewriting any edge).
    const migratedNode = migrated.nodes.find((node) => node.id === 'triage');
    expect(migratedNode?.kind).toBe('decision');
    expect(migrated.edges.map((edge) => edge.port).sort()).toEqual(['abstain', 'error', 'risk:hi', 'topic:billing', 'urgent:match']);
  });

  test('is data-preserving: does not mutate the input group node', () => {
    const group = groupNode();
    const snapshot = structuredClone(group);
    groupNodeToDecisionNode(group);
    expect(group).toEqual(snapshot);
  });

  test('a single-member group converts to a one-question decision', () => {
    const decision = groupNodeToDecisionNode({
      id: 'solo',
      kind: 'group',
      enabled: true,
      order: 0,
      members: [{ id: 'only', kind: 'noul', prompt: 'Done?', threshold: 0.5 }],
    });
    expect(decision.questions).toHaveLength(1);
    expect(decision.questions[0]).toEqual({ id: 'only', kind: 'noul', prompt: 'Done?', threshold: 0.5 });
    // A group with no `prompt` yields a decision with no `prompt` (optional, omitted).
    expect(decision.prompt).toBeUndefined();
  });
});
