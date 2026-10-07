import { describe, expect, test } from 'bun:test';
import {
  createIntentStepSystemOneGraphPreset,
  createLegacySystemOneGraphPreset,
  createSystemOneGraphPreset,
  isUpgradableSystemOnePreset,
  usesIntentStepDecisionGraph,
} from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { createShippedConcretePreset, createShippedInertPreset } from '@/server/lilka/messages/domain/services/system-one-shipped-presets';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

const decisionOf = (graph: DecisionGraphV1) => {
  const decision = graph.nodes.find((node) => node.id === 'decision');
  if (decision?.kind !== 'decision') throw new Error('decision missing');
  return decision;
};

describe('System One default engine preset', () => {
  test('contains a valid bounded single-decision graph', () => {
    const graph = createSystemOneGraphPreset();
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
    expect(graph.entryNodeId).toBe('decision');
    expect(graph.maxSteps).toBe(4096);
    expect(graph.maxProviderCalls).toBe(4096);
  });
  test('the top level holds one decision plus the deliver and blocked terminals', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.nodes.map((node) => [node.id, node.kind])).toEqual([
      ['decision', 'decision'],
      ['deliver_result', 'terminal'],
      ['blocked', 'terminal'],
    ]);
    expect(graph.nodes.find((node) => node.id === 'deliver_result')).toMatchObject({ result: 'completed', selectedCandidate: 'prior_result' });
  });
  test('owns an empty default-responses list on the graph', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.defaultResponses).toEqual([]);
    expect(DecisionGraphV1Schema.parse({ ...graph, defaultResponses: undefined }).defaultResponses).toEqual([]);
  });
  test('asks one next_action choice with runtime authorized tools', () => {
    const questions = decisionOf(createSystemOneGraphPreset()).questions;
    expect(questions).toHaveLength(1);
    expect(questions[0]?.id).toBe('next_action');
    expect(questions[0]?.sources).toEqual(['authorized_tools', 'default_responses', 'prior_results', 'prior_result_items']);
  });
  test('executes the selected action through a single tool plan', () => {
    expect(decisionOf(createSystemOneGraphPreset()).assembly?.toolPlans).toEqual([
      {
        id: 'act',
        toolRef: { kind: 'fromQuestion', questionId: 'next_action' },
        arguments: {},
      },
    ]);
  });
  test('observes every action result and asks for the next choice', () => {
    expect(createSystemOneGraphPreset().edges.map((edge) => [edge.port, edge.to])).toEqual([
      ['plan:act:success', 'decision'],
      ['plan:act:error', 'decision'],
      ['error', 'blocked'],
      ['abstain', 'blocked'],
    ]);
  });
  test('an edge may be removed and the graph still parses (edges are data)', () => {
    const graph = createSystemOneGraphPreset();
    const withoutOne = { ...graph, edges: graph.edges.filter((edge) => edge.id !== 'decision_abstain') };
    expect(DecisionGraphV1Schema.safeParse(withoutOne).success).toBe(true);
  });
  test('detects superseded intent/step graphs', () => {
    expect(usesIntentStepDecisionGraph(createIntentStepSystemOneGraphPreset())).toBe(true);
    expect(usesIntentStepDecisionGraph(createSystemOneGraphPreset())).toBe(false);
  });
});

describe('isUpgradableSystemOnePreset', () => {
  const canComplete = createShippedInertPreset();
  const firstActionLoop = createShippedConcretePreset;

  test('recognizes the inert can_complete default and the first action loop', () => {
    expect(isUpgradableSystemOnePreset(canComplete)).toBe(true);
    expect(isUpgradableSystemOnePreset(firstActionLoop())).toBe(true);
    expect(isUpgradableSystemOnePreset(createIntentStepSystemOneGraphPreset())).toBe(true);
  });
  test('leaves the current default and any edited graph alone', () => {
    expect(isUpgradableSystemOnePreset(createSystemOneGraphPreset())).toBe(false);
    expect(isUpgradableSystemOnePreset({ ...canComplete, edges: canComplete.edges.slice(1) })).toBe(false);
    const edited = firstActionLoop();
    decisionOf(edited).questions.push({ id: 'q2', kind: 'noul', prompt: 'Is this urgent?', threshold: 0.5 });
    expect(isUpgradableSystemOnePreset(edited)).toBe(false);
  });
});
