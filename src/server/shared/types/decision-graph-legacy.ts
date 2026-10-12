import type {
  DecisionGraphNode,
  DecisionGraphQuestion,
  DecisionGraphV1,
  TopLevelDecisionGraphNode,
} from '@/server/shared/types/decision-graph';
import { DecisionGraphV1Schema, decisionQuestionPorts, groupNodeToDecisionNode } from '@/server/shared/types/decision-graph';

/** Minimal valid graph used when legacy snapshot conversion cannot produce a schema-valid graph. */
export function emptyDecisionGraphFallback(): DecisionGraphV1 {
  return {
    version: 1,
    revision: 0,
    entryNodeId: 'decision',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'decision',
        kind: 'decision',
        prompt: 'Decide the outcome for the request.',
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'outcome',
            kind: 'choice',
            prompt: 'Can the request be completed?',
            options: [
              { id: 'completed', description: 'Complete' },
              { id: 'blocked', description: 'Blocked' },
            ],
            sources: [],
          },
        ],
      },
      { id: 'completed', kind: 'terminal', result: 'completed', reason: 'Done.' },
      { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'Blocked.' },
    ],
    edges: [
      { id: 'completed', from: 'decision', port: 'outcome:completed', to: 'completed', priority: 0, enabled: true },
      { id: 'blocked', from: 'decision', port: 'outcome:blocked', to: 'blocked', priority: 1, enabled: true },
      { id: 'decision_error', from: 'decision', port: 'error', to: 'blocked', priority: 2, enabled: true },
      { id: 'decision_abstain', from: 'decision', port: 'abstain', to: 'blocked', priority: 3, enabled: true },
    ],
    defaultResponses: [],
  };
}

export type LegacyDecisionGraph = Omit<DecisionGraphV1, 'nodes'> & { nodes: DecisionGraphNode[] };

function isQuestionNode(node: DecisionGraphNode): node is Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }> {
  return node.kind === 'choice' || node.kind === 'score' || node.kind === 'noul';
}

function questionNodeToDecisionQuestion(node: Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>): DecisionGraphQuestion {
  if (node.kind === 'noul') return { id: node.id, kind: 'noul', prompt: node.prompt, threshold: node.threshold };
  if (node.kind === 'score') return { id: node.id, kind: 'score', prompt: node.prompt, legend: node.legend, ranges: node.ranges };
  return { id: node.id, kind: 'choice', prompt: node.prompt, options: node.options, sources: node.sources };
}

/** Read-only retrocompat: convert legacy multi-node graphs into the single-decision shape. */
export function legacyGraphToSingleDecision(graph: LegacyDecisionGraph): DecisionGraphV1 {
  const fallback = emptyDecisionGraphFallback();
  if (graph.entryNodeId === null || graph.nodes.length === 0) return fallback;

  const topLevelDecisions = graph.nodes.filter((node) => node.kind === 'decision');
  const questionNodes = graph.nodes.filter(isQuestionNode);
  const groupNodes = graph.nodes.filter((node): node is Extract<DecisionGraphNode, { kind: 'group' }> => node.kind === 'group');

  if (topLevelDecisions.length === 1 && questionNodes.length === 0 && groupNodes.length === 0) {
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    return parsed.success ? parsed.data : fallback;
  }

  const questions: DecisionGraphQuestion[] = [
    ...questionNodes.map(questionNodeToDecisionQuestion),
    ...groupNodes.flatMap((group) => groupNodeToDecisionNode(group).questions),
  ];

  if (questions.length === 0) return fallback;

  const ids = new Set<string>();
  for (const question of questions) {
    if (ids.has(question.id)) return fallback;
    ids.add(question.id);
  }
  if (questions.length > 16) return fallback;

  const [entryQuestion] = questions;
  const entryPorts = decisionQuestionPorts(entryQuestion).filter((port) => port !== 'error' && port !== 'abstain');
  const decisionNode: TopLevelDecisionGraphNode = {
    id: 'decision',
    kind: 'decision',
    prompt: 'Decide the outcome for the request.',
    enabled: true,
    order: 0,
    questions,
  };
  const edges: DecisionGraphV1['edges'] = [
    ...entryPorts.map((port, index) => ({
      id: `route_${entryQuestion.id}_${port}`,
      from: 'decision',
      port: `${entryQuestion.id}:${port}`,
      to: index === 0 ? 'completed' : 'blocked',
      priority: index,
      enabled: true,
    })),
    { id: 'decision_error', from: 'decision', port: 'error', to: 'blocked', priority: entryPorts.length, enabled: true },
    { id: 'decision_abstain', from: 'decision', port: 'abstain', to: 'blocked', priority: entryPorts.length + 1, enabled: true },
  ];

  const candidate: DecisionGraphV1 = {
    version: 1,
    revision: graph.revision,
    entryNodeId: 'decision',
    maxSteps: graph.maxSteps,
    maxProviderCalls: graph.maxProviderCalls,
    nodes: [
      decisionNode,
      { id: 'completed', kind: 'terminal', result: 'completed', reason: 'Entregar a resposta ao usuário.' },
      { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'Não foi possível atender ao pedido.' },
    ],
    edges,
    defaultResponses: graph.defaultResponses,
  };

  const parsed = DecisionGraphV1Schema.safeParse(candidate);
  return parsed.success ? parsed.data : fallback;
}
