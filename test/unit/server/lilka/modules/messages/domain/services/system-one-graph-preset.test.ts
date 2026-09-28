import { describe, expect, test } from 'bun:test';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

describe('System One editable preset (Phase A — single decision)', () => {
  test('contains a valid bounded single-decision graph', () => {
    const graph = createSystemOneGraphPreset();
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
    expect(graph.entryNodeId).toBe('decision');
    expect(graph.maxSteps).toBe(12);
  });
  test('the top level holds only decision + terminal nodes', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.nodes.map((node) => node.kind).sort()).toEqual(['decision', 'terminal', 'terminal']);
    const entry = graph.nodes.find((node) => node.id === graph.entryNodeId);
    expect(entry?.kind).toBe('decision');
  });
  test('the entry decision has at least one question', () => {
    const graph = createSystemOneGraphPreset();
    const decision = graph.nodes.find((node) => node.id === 'decision');
    expect(decision?.kind).toBe('decision');
    if (decision?.kind === 'decision') expect(decision.questions.length).toBeGreaterThanOrEqual(1);
  });
  test('owns an empty default-responses list on the graph', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.defaultResponses).toEqual([]);
    // The graph is the source of truth for ready-made responses that travel with each snapshot.
    expect(DecisionGraphV1Schema.parse({ ...graph, defaultResponses: undefined }).defaultResponses).toEqual([]);
  });
  test('routes every decision answer, including error and abstain, so no answer dangles', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.edges.filter((edge) => edge.from === 'decision').map((edge) => [edge.port, edge.to])).toEqual([
      ['can_complete:complete', 'completed'],
      ['can_complete:block', 'blocked'],
      ['error', 'blocked'],
      ['abstain', 'blocked'],
    ]);
  });
  test('terminals cover both completed and blocked outcomes', () => {
    const graph = createSystemOneGraphPreset();
    const results = graph.nodes.filter((node) => node.kind === 'terminal').map((node) => (node.kind === 'terminal' ? node.result : undefined));
    expect(results.sort()).toEqual(['blocked', 'completed']);
  });
  test('an edge may be removed and the graph still parses (edges are data)', () => {
    const graph = createSystemOneGraphPreset();
    const withoutOne = { ...graph, edges: graph.edges.filter((edge) => edge.id !== 'decision_abstain') };
    expect(DecisionGraphV1Schema.safeParse(withoutOne).success).toBe(true);
  });
});
