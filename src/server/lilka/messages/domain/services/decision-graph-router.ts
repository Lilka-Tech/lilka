import type { DecisionAnswer, DecisionGraphEdge, DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';

export type GraphSignal = {
  nodeId: string;
  answer: DecisionAnswer | { kind: 'error' } | { kind: 'tool_success' } | { kind: 'tool_error' };
};
export type MatchedRoute = {
  edge: DecisionGraphEdge;
  target: DecisionGraphNode;
};

const dynamicPort = (id: string): string | null => {
  if (id.startsWith('tool:')) return 'authorized_tools';
  if (id.startsWith('default:')) return 'default_responses';
  if (id.startsWith('result:')) return 'prior_results';
  if (id.startsWith('value:')) return 'schema_arguments';
  return null;
};

function choicePorts(node: Extract<DecisionGraphNode, { kind: 'choice' }>, selectedId: string): string[] {
  const sourcePort = dynamicPort(selectedId);
  const argumentPort = node.sources.includes('schema_arguments') && selectedId.startsWith('value:') ? ['selected'] : [];
  return [selectedId, ...(sourcePort ? [sourcePort] : []), ...argumentPort];
}

function scorePorts(node: Extract<DecisionGraphNode, { kind: 'score' }>, expected: number): string[] {
  return node.ranges.filter((range) => expected >= range.minimum && expected <= range.maximum).map((range) => range.id);
}

function questionPorts(node: DecisionGraphNode, answer: GraphSignal['answer']): string[] | null {
  if (node.kind === 'choice' && answer.kind === 'choice') return choicePorts(node, answer.selectedId);
  if (node.kind === 'noul' && answer.kind === 'noul') return [answer.probabilityTrue >= node.threshold ? 'match' : 'nonmatch'];
  if (node.kind === 'score' && answer.kind === 'score') return scorePorts(node, answer.expected);
  return null;
}

function effectPorts(node: DecisionGraphNode, answer: GraphSignal['answer']): string[] | null {
  if (node.kind !== 'tool') return null;
  if (answer.kind === 'tool_success') return ['success'];
  if (answer.kind === 'tool_error') return ['error'];
  return null;
}

function portsForSignal(node: DecisionGraphNode, answer: GraphSignal['answer']): string[] {
  if (answer.kind === 'error' || answer.kind === 'abstain') return [answer.kind];
  const ports = questionPorts(node, answer) ?? effectPorts(node, answer);
  if (!ports) throw new Error(`DECISION_GRAPH_ANSWER_KIND_MISMATCH:${node.id}`);
  return ports;
}

/** Pure route selection; a terminal target stops later matching routes. */
export function routeDecisionGraph(graph: DecisionGraphV1, signals: GraphSignal[]): MatchedRoute[] {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const matches: MatchedRoute[] = [];
  for (const signal of signals) {
    const node = nodes.get(signal.nodeId);
    if (!node) throw new Error(`DECISION_GRAPH_NODE_UNAVAILABLE:${signal.nodeId}`);
    if ('enabled' in node && !node.enabled) throw new Error(`DECISION_GRAPH_NODE_DISABLED:${signal.nodeId}`);
    const ports = portsForSignal(node, signal.answer);
    const selected = graph.edges.filter((edge) => edge.enabled && edge.from === signal.nodeId && ports.includes(edge.port));
    if (selected.length === 0) throw new Error(`DECISION_GRAPH_ROUTE_MISSING:${signal.nodeId}`);
    for (const edge of selected) {
      const target = nodes.get(edge.to);
      if (!target) throw new Error(`DECISION_GRAPH_TARGET_UNAVAILABLE:${edge.to}`);
      matches.push({ edge, target });
    }
  }
  matches.sort((a, b) => a.edge.priority - b.edge.priority || a.edge.id.localeCompare(b.edge.id));
  const terminalIndex = matches.findIndex((route) => route.target.kind === 'terminal');
  return terminalIndex === -1 ? matches : matches.slice(0, terminalIndex + 1);
}
