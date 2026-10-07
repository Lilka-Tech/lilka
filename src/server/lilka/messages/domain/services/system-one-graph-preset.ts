import type { DecisionGraphNode, DecisionGraphQuestion, DecisionGraphV1, TopLevelDecisionGraphNode } from '@/server/shared/types/decision-graph';
import { DecisionGraphV1Schema, decisionQuestionPorts, groupNodeToDecisionNode } from '@/server/shared/types/decision-graph';
import { createShippedConcretePreset, createShippedInertPreset } from './system-one-shipped-presets';

/** Default System 1: one choice per provider call (`next_action`), Action Surface fills authorized tools. */
export function createLegacySystemOneGraphPreset(): DecisionGraphV1 {
  return {
    version: 1,
    revision: 0,
    entryNodeId: 'decision',
    maxSteps: 4096,
    maxProviderCalls: 4096,
    nodes: [
      {
        id: 'decision',
        kind: 'decision',
        prompt: 'Choose the next step that best serves the user request.',
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'next_action',
            kind: 'choice',
            prompt: 'Choose the next action that best serves the user request: run an authorized tool, deliver a prior result or ready-made answer, or stop.',
            options: [{ id: 'blocked', description: 'Stop because no authorized action can make progress' }],
            sources: ['authorized_tools', 'default_responses', 'prior_results', 'prior_result_items'],
          },
        ],
        assembly: {
          toolPlans: [
            {
              id: 'act',
              toolRef: { kind: 'fromQuestion', questionId: 'next_action' },
              arguments: {},
            },
          ],
        },
      },
      {
        id: 'deliver_result',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result',
        reason: 'Entregar o resultado da Tool executada.',
      },
      {
        id: 'blocked',
        kind: 'terminal',
        result: 'blocked',
        reason: 'Não foi possível atender ao pedido com as capacidades disponíveis.',
      },
    ],
    edges: [
      { id: 'act_success', from: 'decision', port: 'plan:act:success', to: 'decision', priority: 0, enabled: true },
      { id: 'act_error', from: 'decision', port: 'plan:act:error', to: 'decision', priority: 1, enabled: true },
      { id: 'decision_error', from: 'decision', port: 'error', to: 'blocked', priority: 2, enabled: true },
      { id: 'decision_abstain', from: 'decision', port: 'abstain', to: 'blocked', priority: 3, enabled: true },
    ],
    defaultResponses: [],
  };
}

export function createSystemOneGraphPreset(): DecisionGraphV1 {
  return createLegacySystemOneGraphPreset();
}

/** Shipped intent/step preset (superseded); safe to replace with {@link createSystemOneGraphPreset}. */
export function createIntentStepSystemOneGraphPreset(): DecisionGraphV1 {
  return {
    version: 1,
    revision: 0,
    entryNodeId: 'decision',
    maxSteps: 4096,
    maxProviderCalls: 4096,
    nodes: [
      {
        id: 'decision',
        kind: 'decision',
        prompt: 'Choose intent and the matching step for this turn.',
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'intent',
            kind: 'choice',
            prompt: 'Declare intent: explore the environment, act on a concrete authorized target, or finish the turn.',
            options: [
              { id: 'intent:explore', description: 'Explore — discovery, catalogs, provider focus (not the final answer)' },
              { id: 'intent:act', description: 'Act — one authorized effect in the current focus' },
              { id: 'intent:finish', description: 'Finish — deliver a result, default answer, or stop' },
            ],
            sources: [],
          },
          {
            id: 'step',
            kind: 'choice',
            prompt: 'Pick one step whose prefix matches intent (nav:* for explore, fx:* for act, end:* for finish).',
            options: [{ id: 'step:placeholder', description: 'Runtime-filled from Action Surface (nav:/fx:/end: prefixes)' }],
            sources: ['authorized_tools'],
          },
        ],
        assembly: {
          toolPlans: [
            {
              id: 'act_explore',
              toolRef: { kind: 'fromQuestion', questionId: 'step' },
              arguments: {},
              when: [{ kind: 'choiceIs', questionId: 'intent', optionId: 'intent:explore' }],
            },
            {
              id: 'act_fx',
              toolRef: { kind: 'fromQuestion', questionId: 'step' },
              arguments: {},
              when: [{ kind: 'choiceIs', questionId: 'intent', optionId: 'intent:act' }],
            },
          ],
        },
      },
      {
        id: 'deliver_result',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result',
        reason: 'Entregar o resultado da Tool executada.',
      },
      {
        id: 'blocked',
        kind: 'terminal',
        result: 'blocked',
        reason: 'Não foi possível atender ao pedido com as capacidades disponíveis.',
      },
    ],
    edges: [
      { id: 'act_explore_success', from: 'decision', port: 'plan:act_explore:success', to: 'decision', priority: 0, enabled: true },
      { id: 'act_explore_error', from: 'decision', port: 'plan:act_explore:error', to: 'decision', priority: 1, enabled: true },
      { id: 'act_fx_success', from: 'decision', port: 'plan:act_fx:success', to: 'decision', priority: 2, enabled: true },
      { id: 'act_fx_error', from: 'decision', port: 'plan:act_fx:error', to: 'decision', priority: 3, enabled: true },
      { id: 'decision_error', from: 'decision', port: 'error', to: 'blocked', priority: 4, enabled: true },
      { id: 'decision_abstain', from: 'decision', port: 'abstain', to: 'blocked', priority: 5, enabled: true },
    ],
    defaultResponses: [],
  };
}

export function usesIntentStepDecisionGraph(graph: DecisionGraphV1): boolean {
  const decision = graph.nodes.find((node) => node.id === 'decision' && node.kind === 'decision');
  if (decision?.kind !== 'decision') return false;
  const ids = decision.questions.map((question) => question.id);
  return ids.includes('intent') && ids.includes('step');
}

/**
 * True for a previously shipped default that was never edited: the lone `can_complete` question
 * (which never executed a tool), or an earlier action loop whose `next_action` offered bare tools
 * (optionally with a separate `tool_arguments` question). Each is safe to replace.
 */
export function isUpgradableSystemOnePreset(graph: DecisionGraphV1): boolean {
  const fingerprint = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(fingerprint).join(',')}]`;
    if (value && typeof value === 'object')
      return `{${Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => `${JSON.stringify(key)}:${fingerprint(item)}`)
        .join(',')}}`;
    return JSON.stringify(value) ?? 'undefined';
  };
  const normalized = (candidate: DecisionGraphV1) => {
    const parsed = DecisionGraphV1Schema.parse(candidate);
    return fingerprint({ ...parsed, revision: 0, defaultResponses: [] });
  };
  const current = normalized(createSystemOneGraphPreset());
  if (normalized(graph) === current) return false;
  return [createShippedInertPreset(), createShippedConcretePreset(), createLegacySystemOneGraphPreset(), createIntentStepSystemOneGraphPreset()].some(
    (preset) => normalized(preset) === normalized(graph),
  );
}

// A LEGACY graph is a pre-Phase-A graph whose top-level `nodes` may still hold the removed
// kinds (choice/noul/score/group/tool). We type its nodes with the FULL union
// (`DecisionGraphNode`) — the same union the dormant runtime keeps — while every other field
// matches the current `DecisionGraphV1` shape.
export type LegacyDecisionGraph = Omit<DecisionGraphV1, 'nodes'> & { nodes: DecisionGraphNode[] };

// The port kinds a legacy question node exposes at the TOP level, converted to the composite
// `${questionId}:${port}` ports an assembly-less decision exposes for the same question.
function isQuestionNode(node: DecisionGraphNode): node is Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }> {
  return node.kind === 'choice' || node.kind === 'score' || node.kind === 'noul';
}

// Convert a top-level legacy question node into a decision QUESTION, preserving its `id` and
// every per-type field. A top-level `choice` may carry non-empty `sources` (unlike a group
// member), and a decision question legitimately keeps them — the assembly (absent here) is
// what would resolve dynamic candidates, so a source-less route still validates.
function questionNodeToDecisionQuestion(node: Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>): DecisionGraphQuestion {
  if (node.kind === 'noul') return { id: node.id, kind: 'noul', prompt: node.prompt, threshold: node.threshold };
  if (node.kind === 'score') return { id: node.id, kind: 'score', prompt: node.prompt, legend: node.legend, ranges: node.ranges };
  return { id: node.id, kind: 'choice', prompt: node.prompt, options: node.options, sources: node.sources };
}

/**
 * Decision Card v2 (Phase A) — PURE, deterministic conversion of a LEGACY multi-node graph
 * into a valid SINGLE-DECISION graph. No I/O, no mutation of the input.
 */
export function legacyGraphToSingleDecision(graph: LegacyDecisionGraph): DecisionGraphV1 {
  if (graph.entryNodeId === null || graph.nodes.length === 0) return createSystemOneGraphPreset();

  const topLevelDecisions = graph.nodes.filter((node) => node.kind === 'decision');
  const questionNodes = graph.nodes.filter(isQuestionNode);
  const groupNodes = graph.nodes.filter((node): node is Extract<DecisionGraphNode, { kind: 'group' }> => node.kind === 'group');

  if (topLevelDecisions.length === 1 && questionNodes.length === 0 && groupNodes.length === 0) {
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    return parsed.success ? parsed.data : createSystemOneGraphPreset();
  }

  const questions: DecisionGraphQuestion[] = [
    ...questionNodes.map(questionNodeToDecisionQuestion),
    ...groupNodes.flatMap((group) => groupNodeToDecisionNode(group).questions),
  ];

  if (questions.length === 0) return createSystemOneGraphPreset();

  const ids = new Set<string>();
  for (const question of questions) {
    if (ids.has(question.id)) return createSystemOneGraphPreset();
    ids.add(question.id);
  }
  if (questions.length > 16) return createSystemOneGraphPreset();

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
  return parsed.success ? parsed.data : createSystemOneGraphPreset();
}
