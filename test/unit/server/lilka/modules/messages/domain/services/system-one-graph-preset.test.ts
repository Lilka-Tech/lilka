import { describe, expect, test } from 'bun:test';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

describe('System One editable preset', () => {
  test('contains a valid bounded graph', () => {
    const graph = createSystemOneGraphPreset();
    expect(DecisionGraphV1Schema.safeParse(graph).success).toBe(true);
    expect(graph.entryNodeId).toBe('next_action');
    expect(graph.maxSteps).toBe(12);
  });
  test('exposes dynamic Tool, default response, and prior-result routes', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.edges.filter((edge) => edge.from === 'next_action').map((edge) => [edge.port, edge.to])).toEqual([
      ['authorized_tools', 'arguments'],
      ['default_responses', 'return_default'],
      ['prior_results', 'return_result'],
      ['blocked', 'blocked'],
    ]);
  });
  test('exposes schema argument selection and Tool invocation', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.edges.find((edge) => edge.id === 'arguments_ready')).toMatchObject({ from: 'arguments', port: 'selected', to: 'invoke_tool' });
    expect(graph.nodes.find((node) => node.id === 'invoke_tool')).toMatchObject({
      kind: 'tool',
      selectedCandidate: true,
      argumentSource: 'schema_choice',
    });
  });
  test('exposes repeat on success and error as removable graph edges', () => {
    const graph = createSystemOneGraphPreset();
    expect(graph.edges.filter((edge) => edge.from === 'invoke_tool').map((edge) => edge.port)).toEqual(['success', 'error']);
    const withoutRepeat = {
      ...graph,
      edges: graph.edges.filter((edge) => edge.id !== 'repeat_after_tool'),
    };
    expect(withoutRepeat.edges.some((edge) => edge.from === 'invoke_tool' && edge.port === 'success')).toBe(false);
    expect(DecisionGraphV1Schema.safeParse(withoutRepeat).success).toBe(true);
  });
});
