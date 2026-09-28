import { describe, expect, test } from 'bun:test';
import {
  createSystemOneGraphPreset,
  type LegacyDecisionGraph,
  legacyGraphToSingleDecision,
} from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { type DecisionGraphNode, DecisionGraphV1Schema, groupNodeToDecisionNode } from '@/server/shared/types/decision-graph';

// A group node with one member of EACH type. A choice member always has empty `sources`
// (validated at authoring time), so the migration is a direct copy — no assembly needed.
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

describe('groupNodeToDecisionNode (pure node conversion)', () => {
  test('produces a decision node preserving id, ordering, and presentational fields', () => {
    const decision = groupNodeToDecisionNode(groupNode());
    expect(decision.kind).toBe('decision');
    expect(decision.id).toBe('triage');
    expect(decision.prompt).toBe('Triage the request');
    expect(decision.enabled).toBe(true);
    expect(decision.order).toBe(3);
    expect(decision.groupId).toBe('lane-1');
    expect(decision.groupOrder).toBe(2);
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
    expect(decision.prompt).toBeUndefined();
  });
});

// A LEGACY multi-node graph: a top-level group, two top-level choice questions, a tool, and a
// terminal, wired by legacy composite/per-question ports. This shape is NO LONGER valid under
// the Phase A top-level schema; the helper encapsulates it into a single decision.
const legacyGraph = (): LegacyDecisionGraph => ({
  version: 1,
  revision: 4,
  entryNodeId: 'triage',
  maxSteps: 32,
  maxProviderCalls: 16,
  defaultResponses: [],
  nodes: [
    groupNode(),
    { id: 'pick', kind: 'choice', prompt: 'Next?', enabled: true, order: 1, options: [{ id: 'go', description: 'Go' }], sources: ['authorized_tools'] },
    { id: 'gate', kind: 'noul', prompt: 'Safe?', enabled: true, order: 2, threshold: 0.5 },
    { id: 'run', kind: 'tool', toolId: 'search', argumentSource: 'fixed' },
    { id: 'end', kind: 'terminal', result: 'completed' },
  ],
});

describe('legacyGraphToSingleDecision (Phase A pure conversion)', () => {
  test('a legacy multi-question graph becomes a valid single-decision graph', () => {
    const converted = legacyGraphToSingleDecision(legacyGraph());
    expect(DecisionGraphV1Schema.safeParse(converted).success).toBe(true);
    // Exactly one decision (entry) + terminals at the top level.
    expect(converted.nodes.filter((node) => node.kind === 'decision')).toHaveLength(1);
    expect(converted.nodes.every((node) => node.kind === 'decision' || node.kind === 'terminal')).toBe(true);
    expect(converted.entryNodeId).toBe('decision');
  });

  test('collects every legacy question (top-level + group members) into the single decision', () => {
    const converted = legacyGraphToSingleDecision(legacyGraph());
    const decision = converted.nodes.find((node) => node.id === 'decision');
    expect(decision?.kind).toBe('decision');
    if (decision?.kind === 'decision')
      // top-level choice `pick`, top-level noul `gate`, then the group members urgent/topic/risk.
      expect(decision.questions.map((question) => question.id)).toEqual(['pick', 'gate', 'urgent', 'topic', 'risk']);
  });

  test('is pure: does not mutate the input legacy graph', () => {
    const graph = legacyGraph();
    const snapshot = structuredClone(graph);
    legacyGraphToSingleDecision(graph);
    expect(graph).toEqual(snapshot);
  });

  test('a graph already in single-decision shape passes through unchanged (re-validated)', () => {
    const preset = createSystemOneGraphPreset();
    const converted = legacyGraphToSingleDecision(preset);
    expect(converted).toEqual(preset);
  });

  test('an empty / entry-less graph falls back to the preset', () => {
    const preset = createSystemOneGraphPreset();
    expect(legacyGraphToSingleDecision({ ...legacyGraph(), entryNodeId: null, nodes: [] })).toEqual(preset);
    expect(legacyGraphToSingleDecision({ ...legacyGraph(), entryNodeId: null })).toEqual(preset);
  });

  test('a graph with no convertible questions (only tool/terminal) falls back to the preset', () => {
    const preset = createSystemOneGraphPreset();
    const graph: LegacyDecisionGraph = {
      ...legacyGraph(),
      entryNodeId: 'run',
      nodes: [
        { id: 'run', kind: 'tool', toolId: 'search', argumentSource: 'fixed' },
        { id: 'end', kind: 'terminal', result: 'completed' },
      ],
    };
    expect(legacyGraphToSingleDecision(graph)).toEqual(preset);
  });

  test('duplicate question ids across legacy nodes fall back to the preset (cannot merge losslessly)', () => {
    const preset = createSystemOneGraphPreset();
    const graph: LegacyDecisionGraph = {
      ...legacyGraph(),
      entryNodeId: 'a',
      nodes: [
        { id: 'a', kind: 'noul', prompt: 'A?', enabled: true, order: 0, threshold: 0.5 },
        { id: 'a', kind: 'noul', prompt: 'A again?', enabled: true, order: 1, threshold: 0.5 },
        { id: 'end', kind: 'terminal', result: 'completed' },
      ],
    };
    expect(legacyGraphToSingleDecision(graph)).toEqual(preset);
  });
});
