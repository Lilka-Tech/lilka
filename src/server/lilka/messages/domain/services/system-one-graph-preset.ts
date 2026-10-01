import type { DecisionGraphNode, DecisionGraphQuestion, DecisionGraphV1, TopLevelDecisionGraphNode } from '@/server/shared/types/decision-graph';
import { DecisionGraphV1Schema, decisionQuestionPorts, groupNodeToDecisionNode } from '@/server/shared/types/decision-graph';
import { createShippedConcretePreset, createShippedInertPreset } from './system-one-shipped-presets';

/** Catalogs the default action question offers: tools as concrete calls, ready-made answers and prior results. */
const DEFAULT_ACTION_SOURCES = ['authorized_tools', 'default_responses', 'prior_results', 'prior_result_items'] as const;

/**
 * The default System 1 engine is a model-agnostic agent step inside ONE decision (one provider
 * call): `next_action` offers the tools most relevant to the request as CONCRETE calls — each
 * with its arguments already grounded in the workspace, the message and the tool schema — next to
 * the prior results, ready-made answers and `blocked`. Choice models decide reliably among a few
 * concrete options but not over a whole catalog, so the engine shortlists and grounds, and the
 * model only picks. The `act` plan executes the selected action and observes its result; the
 * decision is asked again so the engine can continue or explicitly deliver a result. Picking a prior
 * result / ready-made answer / `blocked` ends the run presenting it. Bounded by `maxSteps`,
 * `maxProviderCalls` and the repeated-effect / repeated-failure guards.
 */
export function createSystemOneGraphPreset(): DecisionGraphV1 {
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
        prompt: 'Choose the next step that best serves the user request.',
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'next_action',
            kind: 'choice',
            prompt: 'Choose the next action that best serves the user request: run an authorized tool, deliver a prior result or ready-made answer, or stop.',
            options: [{ id: 'blocked', description: 'Stop because no authorized action can make progress' }],
            sources: [...DEFAULT_ACTION_SOURCES],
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
  return [createShippedInertPreset(), createShippedConcretePreset()].some((preset) => normalized(preset) === normalized(graph));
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
 *
 * Strategy (encapsulate, don't reroute): collect every legacy QUESTION — top-level
 * choice/noul/score plus each `group`'s members (reusing `groupNodeToDecisionNode`) — into the
 * questions of ONE `decision` (the entry). We do NOT attempt to reconstruct the old edges
 * BETWEEN isolated question nodes: routes between separate top-level questions are not
 * expressible as a single decision's ports. Instead the decision links to `completed`/`blocked`
 * terminals by the composite `${firstQuestionId}:${port}` ports (assembly-less), with
 * node-level `error`/`abstain` also terminating — so nothing dangles.
 *
 * Fallbacks to `createSystemOneGraphPreset()` when a faithful single-decision cannot be built:
 * - an empty graph or one without an entry node;
 * - a graph that yields zero questions (e.g. only tool/terminal nodes);
 * - a graph that already has a single top-level `decision` is returned re-validated UNCHANGED
 *   (it is already in the target shape).
 * Duplicate question ids across the collected legacy questions also fall back to the preset,
 * since a decision requires unique question ids and silently renaming would lose fidelity.
 */
export function legacyGraphToSingleDecision(graph: LegacyDecisionGraph): DecisionGraphV1 {
  // Empty / entry-less graphs carry no authored intent to preserve → default preset.
  if (graph.entryNodeId === null || graph.nodes.length === 0) return createSystemOneGraphPreset();

  const topLevelDecisions = graph.nodes.filter((node) => node.kind === 'decision');
  const questionNodes = graph.nodes.filter(isQuestionNode);
  const groupNodes = graph.nodes.filter((node): node is Extract<DecisionGraphNode, { kind: 'group' }> => node.kind === 'group');

  // Already single-decision (one decision, no legacy question/group nodes): re-validate and
  // return unchanged — it is already in the target shape. safeParse guards malformed input.
  if (topLevelDecisions.length === 1 && questionNodes.length === 0 && groupNodes.length === 0) {
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    return parsed.success ? parsed.data : createSystemOneGraphPreset();
  }

  // Collect legacy questions: top-level choice/noul/score become questions directly; each
  // group contributes its members (via the pure group→decision conversion). Order is stable:
  // top-level questions first (in graph order), then each group's questions (in graph order).
  const questions: DecisionGraphQuestion[] = [
    ...questionNodes.map(questionNodeToDecisionQuestion),
    ...groupNodes.flatMap((group) => groupNodeToDecisionNode(group).questions),
  ];

  // Nothing to encapsulate (only tool/terminal/decision-with-extras we cannot merge) → preset.
  if (questions.length === 0) return createSystemOneGraphPreset();

  // A decision requires unique question ids; if the legacy graph reused ids across nodes we
  // cannot merge without losing fidelity, so fall back to the deterministic preset.
  const ids = new Set<string>();
  for (const question of questions) {
    if (ids.has(question.id)) return createSystemOneGraphPreset();
    ids.add(question.id);
  }
  // A decision holds at most 16 questions; more than that cannot be one decision → preset.
  if (questions.length > 16) return createSystemOneGraphPreset();

  // Route the FIRST question's answer ports to terminals: `completed` for the first answer
  // port, `blocked` for the rest, plus node-level error/abstain → blocked. This gives a valid,
  // fully-routed single decision without inventing assembly the legacy graph never declared.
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

  // Guard: any residual invalidity (e.g. a question that fails deep validation) → preset. Keeps
  // the helper total and its output ALWAYS a valid DecisionGraphV1.
  const parsed = DecisionGraphV1Schema.safeParse(candidate);
  return parsed.success ? parsed.data : createSystemOneGraphPreset();
}
