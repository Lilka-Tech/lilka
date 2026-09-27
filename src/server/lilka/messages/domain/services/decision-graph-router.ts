import type { DecisionAnswer, DecisionGraphEdge, DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { groupMemberPorts } from '@/server/shared/types/decision-graph';

export type GraphSignal = {
  nodeId: string;
  answer: DecisionAnswer | { kind: 'error' } | { kind: 'tool_success' } | { kind: 'tool_error' };
  // Present only for a group node: identifies which member this answer belongs to,
  // so the router emits the COMPOSITE port `${memberId}:${port}`. A group emits one
  // signal per member; the terminal-cut/priority ordering then applies across them.
  memberId?: string;
};
export type MatchedRoute = {
  edge: DecisionGraphEdge;
  target: DecisionGraphNode;
};

const dynamicPort = (id: string): string | null => {
  if (id.startsWith('tool:')) return 'authorized_tools';
  if (id.startsWith('default:')) return 'default_responses';
  if (id.startsWith('result:')) return 'prior_results';
  if (id.startsWith('item:')) return 'prior_result_items';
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

/**
 * Ports for ONE member of a group signal, as COMPOSITE `${memberId}:${port}`. Reuses
 * the same per-type answer→port logic as standalone question nodes, then prefixes with
 * the member id so each member routes independently. A member `error`/`abstain` answer
 * yields `${memberId}:error` / `${memberId}:abstain` (not the group-level ports).
 */
function groupPorts(node: Extract<DecisionGraphNode, { kind: 'group' }>, memberId: string, answer: GraphSignal['answer']): string[] {
  const member = node.members.find((candidate) => candidate.id === memberId);
  if (!member) throw new Error(`DECISION_GRAPH_GROUP_MEMBER_UNAVAILABLE:${node.id}:${memberId}`);
  const bare =
    answer.kind === 'error' || answer.kind === 'abstain'
      ? [answer.kind]
      : member.kind === 'choice' && answer.kind === 'choice'
        ? // A group choice member has fixed options only (no dynamic sources), so the
          // selected option id is its own port.
          groupMemberPorts(member).includes(answer.selectedId)
          ? [answer.selectedId]
          : (() => {
              throw new Error(`DECISION_GRAPH_ANSWER_KIND_MISMATCH:${node.id}:${memberId}`);
            })()
        : member.kind === 'noul' && answer.kind === 'noul'
          ? [answer.probabilityTrue >= member.threshold ? 'match' : 'nonmatch']
          : member.kind === 'score' && answer.kind === 'score'
            ? member.ranges.filter((range) => answer.expected >= range.minimum && answer.expected <= range.maximum).map((range) => range.id)
            : (() => {
                throw new Error(`DECISION_GRAPH_ANSWER_KIND_MISMATCH:${node.id}:${memberId}`);
              })();
  return bare.map((port) => `${memberId}:${port}`);
}

function effectPorts(node: DecisionGraphNode, answer: GraphSignal['answer']): string[] | null {
  if (node.kind !== 'tool') return null;
  if (answer.kind === 'tool_success') return ['success'];
  if (answer.kind === 'tool_error') return ['error'];
  return null;
}

function portsForSignal(node: DecisionGraphNode, answer: GraphSignal['answer'], memberId?: string): string[] {
  // A group signal carrying a memberId routes that member's composite port(s). A group
  // error/abstain WITHOUT a memberId is a whole-call failure → group-level error/abstain.
  if (node.kind === 'group') {
    if (memberId === undefined) {
      if (answer.kind === 'error' || answer.kind === 'abstain') return [answer.kind];
      throw new Error(`DECISION_GRAPH_ANSWER_KIND_MISMATCH:${node.id}`);
    }
    return groupPorts(node, memberId, answer);
  }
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
    const ports = portsForSignal(node, signal.answer, signal.memberId);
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
