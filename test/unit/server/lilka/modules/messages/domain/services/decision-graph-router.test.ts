import { describe, expect, test } from 'bun:test';
import { routeDecisionGraph } from '@/server/lilka/messages/domain/services/decision-graph-router';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const preset = createSystemOneGraphPreset;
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
    const withoutErrorRoute = { ...graph, edges: graph.edges.filter((edge) => edge.id !== 'next_action_error') };
    expect(() => routeDecisionGraph(withoutErrorRoute, [{ nodeId: 'next_action', answer: { kind: 'error' } }])).toThrow('DECISION_GRAPH_ROUTE_MISSING:next_action');
  });
});
