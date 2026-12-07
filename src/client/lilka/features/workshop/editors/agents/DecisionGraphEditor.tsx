import { type ReactNode, useId, useState } from 'react';
import './decision-graph.css';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { t as uiText } from '@/client/lilka/i18n';
import type {
  DecisionGraphArgSource,
  DecisionGraphCondition,
  DecisionGraphDecisionNode,
  DecisionGraphEdge,
  DecisionGraphNode,
  DecisionGraphQuestion,
  DecisionGraphRoute,
  DecisionGraphToolPlan,
  DecisionGraphV1,
} from '@/server/shared/types/decision-graph';
import { DECISION_QUESTION_SOURCE_KINDS, DEFAULT_CHOICE_QUESTION_SOURCES, decisionQuestionPorts, groupMemberPorts } from '@/server/shared/types/decision-graph';

type Props = {
  graph: DecisionGraphV1;
  onChange: (graph: DecisionGraphV1) => void;
  errors?: string[];
  preview?: boolean;
  availableTools?: string[];
  /** Agent runtime: one fixed decision + terminals — no add-step toolbar or flow summary strip. */
  agentRuntime?: boolean;
  /** Replaces the graph with the shipped default engine (runtime only). */
  onResetToDefault?: () => void;
};

type QuestionNode = Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>;
type ChoiceNode = Extract<DecisionGraphNode, { kind: 'choice' }>;
type ScoreNode = Extract<DecisionGraphNode, { kind: 'score' }>;
type GroupNode = Extract<DecisionGraphNode, { kind: 'group' }>;
type DecisionNode = DecisionGraphDecisionNode;

function InlineInfoTip({ label }: { label: string }) {
  return (
    <button type="button" className="lk-inline-info-tip" aria-label={label} onClick={(event) => event.stopPropagation()}>
      <Icon name="Info" size="sm" />
      <span className="lk-inline-info-tip__panel" role="tooltip">
        {label}
      </span>
    </button>
  );
}

function SectionDivider({ label }: { label: string }) {
  return (
    <div className="lk-section-divider" role="presentation">
      <span className="lk-section-divider__line" aria-hidden="true" />
      <span className="lk-section-divider__label">{label}</span>
      <span className="lk-section-divider__line" aria-hidden="true" />
    </div>
  );
}

/** Runtime section shell — matches agent Capabilities cards (Ferramentas / Skills). */
function RuntimeSectionCard({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="lk-runtime-section-card" aria-label={title}>
      <header className="lk-runtime-section-card__head">
        <div className="lk-runtime-section-card__heading">
          <h2 className="lk-runtime-section-card__title">{title}</h2>
          {subtitle ? <p className="lk-runtime-section-card__subtitle">{subtitle}</p> : null}
        </div>
        {actions}
      </header>
      <div className="lk-runtime-section-card__body">{children}</div>
    </section>
  );
}
type ToolNode = Extract<DecisionGraphNode, { kind: 'tool' }>;

const isQuestion = (node: DecisionGraphNode): node is QuestionNode => node.kind === 'choice' || node.kind === 'noul' || node.kind === 'score';

const newId = (prefix: string) => `${prefix}.${crypto.randomUUID()}`;

const KIND_BADGE: Record<DecisionGraphNode['kind'], string> = {
  choice: uiText('decisionFlow.kindBadgeChoice'),
  noul: uiText('decisionFlow.kindBadgeBool'),
  score: uiText('decisionFlow.kindBadgeScore'),
  group: uiText('decisionFlow.kindBadgeGroup'),
  tool: uiText('decisionFlow.kindBadgeTool'),
  terminal: uiText('decisionFlow.kindBadgeTerminal'),
  decision: uiText('decisionFlow.kindBadgeDecision'),
};
const KIND_HELP: Record<DecisionGraphNode['kind'], string> = {
  choice: uiText('decisionFlow.kindHelpChoice'),
  noul: uiText('decisionFlow.kindHelpBool'),
  score: uiText('decisionFlow.kindHelpScore'),
  group: uiText('decisionFlow.kindHelpGroup'),
  tool: uiText('decisionFlow.kindHelpTool'),
  terminal: uiText('decisionFlow.kindHelpTerminal'),
  decision: uiText('decisionFlow.kindHelpDecision'),
};
// A switch avoids linting object literals keyed by the runtime snake_case port ids.
function label(value: string): string {
  switch (value) {
    case 'authorized_tools':
      return uiText('decisionFlow.sourceAuthorizedTools');
    case 'default_responses':
      return uiText('decisionFlow.sourceDefaultResponses');
    case 'prior_results':
      return uiText('decisionFlow.sourcePriorResults');
    case 'prior_result_items':
      return uiText('decisionFlow.sourcePriorResultItems');
    case 'schema_arguments':
      return uiText('decisionFlow.sourceSchemaArguments');
    case 'selected':
      return uiText('decisionFlow.sourceSelected');
    case 'success':
      return uiText('decisionFlow.sourceSuccess');
    case 'error':
      return uiText('decisionFlow.sourceError');
    case 'abstain':
      return uiText('decisionFlow.sourceAbstain');
    default:
      return value;
  }
}

/**
 * Honest microcopy for each dynamic choice source: what it injects at runtime and
 * which routing port the answer produces. Mirrors `graphQuestion`/snapshot behavior
 * (one candidate per prior tool observation — it does not split arrays).
 */
function sourceDescription(source: 'authorized_tools' | 'default_responses' | 'prior_results' | 'prior_result_items' | 'schema_arguments'): string {
  switch (source) {
    case 'authorized_tools':
      return uiText('decisionFlow.sourceDescAuthorizedTools');
    case 'prior_results':
      return uiText('decisionFlow.sourceDescPriorResults');
    case 'prior_result_items':
      return uiText('decisionFlow.sourceDescPriorResultItems');
    case 'default_responses':
      return uiText('decisionFlow.sourceDescDefaultResponses');
    case 'schema_arguments':
      return uiText('decisionFlow.sourceDescSchemaArguments');
  }
}

/**
 * An answer a node can produce, plus the "meaning" hint. This is the single model
 * the UI renders: input question → each possible answer → a destination edge.
 * `port` matches the runtime routing port; the UI reads/writes edges by (from, port).
 */
type AnswerVariation = {
  port: string;
  label: string;
  detail?: string;
  tag?: string;
};

/** Human-readable summary of a single decision condition ("Q relevance ≥ 0.7"). */
function describeCondition(condition: DecisionGraphCondition): string {
  if (condition.kind === 'noulAtLeast')
    return uiText('decisionFlow.decisionCondNoul', {
      id: condition.questionId,
      threshold: condition.threshold,
    });
  if (condition.kind === 'scoreAtLeast')
    return uiText('decisionFlow.decisionCondScore', {
      id: condition.questionId,
      level: condition.level,
    });
  if (condition.kind === 'choiceIs')
    return uiText('decisionFlow.decisionCondChoice', {
      id: condition.questionId,
      option: condition.optionId,
    });
  return uiText('decisionFlow.decisionCondConfidence', {
    id: condition.questionId,
    threshold: condition.threshold,
  });
}

/** Joins a decision node's conditions into an "AND" summary the editor shows inline. */
function describeConditions(_node: DecisionNode, conditions?: DecisionGraphCondition[]): string {
  if (!conditions || conditions.length === 0) return uiText('decisionFlow.decisionAlways');
  return conditions.map(describeCondition).join(uiText('decisionFlow.decisionAndJoin'));
}

function answerVariations(node: DecisionGraphNode): AnswerVariation[] {
  if (node.kind === 'noul')
    return [
      {
        port: 'match',
        label: uiText('decisionFlow.answerYes'),
        detail: uiText('decisionFlow.answerConfidenceAtLeast', {
          threshold: node.threshold,
        }),
      },
      {
        port: 'nonmatch',
        label: uiText('decisionFlow.answerNo'),
        detail: uiText('decisionFlow.answerConfidenceBelow', {
          threshold: node.threshold,
        }),
      },
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  if (node.kind === 'score')
    return [
      ...node.ranges.map((range) => ({
        port: range.id,
        label: range.id,
        detail: `${range.minimum} … ${range.maximum}`,
      })),
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  if (node.kind === 'choice')
    return [
      ...node.options.map((option) => ({
        port: option.id,
        label: option.id,
        detail: option.description,
      })),
      ...node.sources.map((source) => ({
        port: source,
        label: label(source),
        detail: uiText('decisionFlow.answerDynamic'),
        tag: uiText('decisionFlow.answerDynamic'),
      })),
      ...(node.sources.includes('schema_arguments')
        ? [
            {
              port: 'selected',
              label: label('selected'),
              detail: uiText('decisionFlow.answerChosenArguments'),
            },
          ]
        : []),
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  if (node.kind === 'group')
    return [
      // Each member exposes its own answer ports as COMPOSITE `${memberId}:${port}`
      // routes, so a group answer can send each member to its own destination.
      ...node.members.flatMap((member) =>
        groupMemberPorts(member).map((port) => ({
          port: `${member.id}:${port}`,
          label: `${member.id}:${label(port)}`,
          detail: uiText('decisionFlow.groupMemberLabel', {
            id: member.id,
            kind: member.kind,
          }),
        })),
      ),
      // Group-level error/abstain: a failed/abstained call for the WHOLE group.
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  if (node.kind === 'decision') {
    const routes = node.assembly?.routes ?? [];
    const plans = node.assembly?.toolPlans ?? [];
    return [
      // One routable port per declared route, in precedence order (first match wins).
      ...routes.map((route, index) => ({
        port: `route:${route.id}`,
        label: uiText('decisionFlow.decisionRouteLabel', { id: route.id }),
        detail: describeConditions(node, route.when),
        tag: uiText('decisionFlow.decisionPrecedence', { n: index + 1 }),
      })),
      // Each tool plan resolves to success/error after it executes.
      ...plans.flatMap((plan) => [
        {
          port: `plan:${plan.id}:success`,
          label: uiText('decisionFlow.decisionPlanSuccess', { id: plan.id }),
          detail: uiText('decisionFlow.decisionPlanSuccessDetail'),
          tag: uiText('decisionFlow.decisionPlanTag'),
        },
        {
          port: `plan:${plan.id}:error`,
          label: uiText('decisionFlow.decisionPlanError', { id: plan.id }),
          detail: uiText('decisionFlow.decisionPlanErrorDetail'),
          tag: uiText('decisionFlow.decisionPlanTag'),
        },
      ]),
      // No assembly → group-like composite per-question ports (migration path), so every
      // answer stays routable exactly like the schema's validDecisionPort allows.
      ...(routes.length === 0 && plans.length === 0
        ? node.questions.flatMap((question) =>
            decisionQuestionPorts(question).map((port) => ({
              port: `${question.id}:${port}`,
              label: `${question.id}:${label(port)}`,
              detail: uiText('decisionFlow.decisionQuestionLabel', {
                id: question.id,
                kind: question.kind,
              }),
            })),
          )
        : []),
      // Node-level error/abstain: the whole provider call failed / the decision abstained.
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  }
  if (node.kind === 'tool')
    return [
      { port: 'success', label: label('success') },
      { port: 'error', label: label('error') },
    ];
  return [];
}

/**
 * Client-only flow validation for the builder. Computes two visual problems the
 * user should see without touching schema/runtime:
 *  - orphan ports: an answer (node,port) with no enabled outgoing edge — the answer
 *    leads nowhere, so at runtime that branch would dead-end.
 *  - unreachable nodes: nodes not reached by BFS from the entry over enabled edges.
 * The `orphanKey` helper keeps a stable (nodeId,port) key for set lookups.
 */
const orphanKey = (nodeId: string, port: string) => `${nodeId}\u0000${port}`;

function computeOrphanPorts(graph: DecisionGraphV1): Set<string> {
  const routed = new Set<string>();
  for (const edge of graph.edges) if (edge.enabled) routed.add(orphanKey(edge.from, edge.port));
  const orphans = new Set<string>();
  for (const node of graph.nodes) {
    // For a choice that reads `schema_arguments`, the router emits both the
    // `schema_arguments` and `selected` ports for the same answer, so routing
    // either one satisfies both. Treat them as equivalent to avoid a false orphan.
    const schemaChoice = node.kind === 'choice' && node.sources.includes('schema_arguments');
    const selectedRouted = schemaChoice && routed.has(orphanKey(node.id, 'selected'));
    const schemaRouted = schemaChoice && routed.has(orphanKey(node.id, 'schema_arguments'));
    // An assembly-less decision makes ONE provider call, so a per-question composite
    // `${q}:error`/`${q}:abstain` and the node-level `error`/`abstain` describe the SAME
    // failure surface. Routing the node-level port satisfies the per-question composites,
    // so treat them as equivalent to avoid false orphans (matches the shipped preset).
    const assemblyLessDecision = node.kind === 'decision' && (node.assembly?.routes ?? []).length === 0;
    const nodeErrorRouted = assemblyLessDecision && routed.has(orphanKey(node.id, 'error'));
    const nodeAbstainRouted = assemblyLessDecision && routed.has(orphanKey(node.id, 'abstain'));
    for (const variation of answerVariations(node)) {
      if (schemaChoice && variation.port === 'schema_arguments' && (schemaRouted || selectedRouted)) continue;
      if (schemaChoice && variation.port === 'selected' && (schemaRouted || selectedRouted)) continue;
      if (assemblyLessDecision && variation.port.endsWith(':error') && nodeErrorRouted) continue;
      if (assemblyLessDecision && variation.port.endsWith(':abstain') && nodeAbstainRouted) continue;
      const key = orphanKey(node.id, variation.port);
      if (!routed.has(key)) orphans.add(key);
    }
  }
  return orphans;
}

function computeUnreachableNodeIds(graph: DecisionGraphV1): Set<string> {
  const all = new Set(graph.nodes.map((node) => node.id));
  const entry = graph.entryNodeId && all.has(graph.entryNodeId) ? graph.entryNodeId : null;
  if (!entry) return all;
  const adjacency = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!edge.enabled) continue;
    adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), edge.to]);
  }
  const reached = new Set<string>([entry]);
  const queue = [entry];
  while (queue.length) {
    const current = queue.shift();
    if (!current) break;
    for (const next of adjacency.get(current) ?? []) {
      if (all.has(next) && !reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  const unreachable = new Set<string>();
  for (const node of graph.nodes) if (!reached.has(node.id)) unreachable.add(node.id);
  return unreachable;
}

// Decision Card v2 (Phase G) — only two node kinds are AUTHORED at the top level: a single
// `decision` (the step) and `terminal` end states. choice/noul/score live only as question
// TYPES inside the decision, so `newNode` no longer builds them as standalone nodes.
const newNode = (kind: 'decision' | 'terminal'): DecisionGraphNode => {
  const id = newId(kind);
  if (kind === 'decision')
    return {
      id,
      kind,
      enabled: true,
      order: 0,
      questions: [{ id: 'q1', kind: 'choice', prompt: 'Choose the next available action.', options: [], sources: ['authorized_tools'] }],
    };
  return { id, kind, result: 'completed' };
};

/**
 * One editable graph. The single-Decision authoring model (Phase G) means the graph holds
 * exactly one `decision` (the step) plus `terminal` end states; the toolbar only adds those.
 */
export function DecisionGraphEditor({ graph, onChange, errors = [], preview = false, availableTools, agentRuntime = false, onResetToDefault }: Props) {
  const [pendingReset, setPendingReset] = useState(false);
  const terminalCount = graph.nodes.filter((node) => node.kind === 'terminal').length;
  const canRemoveNode = (node: DecisionGraphNode) => {
    if (!agentRuntime || preview) return !preview;
    if (node.kind === 'decision') return false;
    if (node.kind === 'terminal' && terminalCount <= 1) return false;
    return true;
  };
  const destinationName = (id: string) => {
    const destination = graph.nodes.find((node) => node.id === id);
    return destination ? `${KIND_BADGE[destination.kind]} · ${destination.id}` : id;
  };
  const bump = (patch: Partial<DecisionGraphV1>) => onChange({ ...graph, revision: graph.revision + 1, ...patch });
  const updateNode = (node: DecisionGraphNode) => {
    if (node.kind === 'decision') {
      const next = applyDecisionNodeUpdate(graph, node);
      bump(agentRuntime ? reconcileRuntimeLoopEdges(next, node) : next);
      return;
    }
    bump({
      nodes: graph.nodes.map((item) => (item.id === node.id ? node : item)),
    });
  };
  const removeNode = (id: string) =>
    bump({
      entryNodeId: graph.entryNodeId === id ? null : graph.entryNodeId,
      nodes: graph.nodes.filter((node) => node.id !== id),
      edges: graph.edges.filter((edge) => edge.from !== id && edge.to !== id),
    });

  // Route a specific answer (from, port) to a destination node — the single edit
  // that couples an answer to the next action. Empty target removes the route.
  const routeAnswer = (from: string, port: string, to: string) => {
    const existing = graph.edges.filter((edge) => edge.from === from && edge.port === port);
    if (!to) {
      bump({
        edges: graph.edges.filter((edge) => !(edge.from === from && edge.port === port)),
      });
      return;
    }
    if (existing.length) {
      bump({
        edges: graph.edges.map((edge) => (edge.from === from && edge.port === port ? { ...edge, to } : edge)),
      });
      return;
    }
    bump({
      edges: [
        ...graph.edges,
        {
          id: newId('edge'),
          from,
          port,
          to,
          priority: graph.edges.length,
          enabled: true,
        },
      ],
    });
  };
  const setRouteEnabled = (from: string, port: string, enabled: boolean) =>
    bump({
      edges: graph.edges.map((edge) => (edge.from === from && edge.port === port ? { ...edge, enabled } : edge)),
    });

  const nodeHasError = (id: string) => {
    const index = graph.nodes.findIndex((node) => node.id === id);
    return index >= 0 && errors.some((error) => error.startsWith(`nodes.${index}.`));
  };

  // Client-only flow problems surfaced in the builder (no schema/runtime change):
  // answers that lead nowhere and steps the entry can never reach.
  const orphanPorts = computeOrphanPorts(graph);
  const unreachableNodeIds = computeUnreachableNodeIds(graph);
  const orphanCount = orphanPorts.size;
  const unreachableCount = [...unreachableNodeIds].filter((id) => id !== graph.entryNodeId).length;
  // A "visual group" exists once any question node carries a groupId; it only
  // changes layout — never the number of provider calls (one call per node).
  const hasGroups = graph.nodes.some((node) => isQuestion(node) && Boolean(node.groupId));
  const hasDecision = graph.nodes.some((node) => node.kind === 'decision');

  // Every node's card is rendered directly (no step selection). Selecting
  return (
    <section className="lk-decision-graph" aria-label={uiText('decisionFlow.diagram')}>
      {!preview && !agentRuntime && (
        <div role="toolbar" aria-label={uiText('decisionFlow.addStep')}>
          <button
            type="button"
            disabled={hasDecision}
            title={hasDecision ? uiText('decisionFlow.addDecisionDisabled') : undefined}
            onClick={() => {
              const node = newNode('decision');
              bump({
                entryNodeId: graph.entryNodeId ?? node.id,
                nodes: [...graph.nodes, node],
              });
            }}
          >
            {uiText('decisionFlow.addDecision')}
          </button>
          <button
            type="button"
            onClick={() => {
              const node = newNode('terminal');
              bump({
                entryNodeId: graph.entryNodeId ?? node.id,
                nodes: [...graph.nodes, node],
              });
            }}
          >
            {uiText('decisionFlow.addKind', { kind: KIND_BADGE.terminal })}
          </button>
        </div>
      )}
      {errors.length > 0 && (
        <div role="alert">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
      {graph.nodes.length === 0 ? (
        <p className="lk-decision-graph__empty">{uiText('decisionFlow.emptyCta')}</p>
      ) : (
        <>
          {!agentRuntime ? (
            <div
              className="lk-decision-graph__problems"
              role="status"
              data-clean={orphanCount === 0 && unreachableCount === 0 ? true : undefined}
              aria-label={uiText('decisionFlow.problemsLabel')}
            >
              {orphanCount === 0 && unreachableCount === 0 ? (
                <span className="lk-decision-graph__problems-ok">{uiText('decisionFlow.problemsNone')}</span>
              ) : (
                <span className="lk-decision-graph__problems-warn">
                  ⚠{' '}
                  {uiText('decisionFlow.problemsSummary', {
                    orphans: orphanCount,
                    unreachable: unreachableCount,
                  })}
                </span>
              )}
              <span className="lk-decision-graph__problems-terminal">{uiText('decisionFlow.terminalCutsHint')}</span>
            </div>
          ) : null}
          {hasGroups ? (
            <p className="lk-decision-graph__group-hint" role="note" aria-label={uiText('decisionFlow.groupVisualHint')}>
              ⓘ {uiText('decisionFlow.groupVisualHint')}
            </p>
          ) : null}
        </>
      )}
      {/* Decision Card v2 (Phase G) — the model holds a SINGLE decision plus terminals, so
			    there is no step selection: every node's card is rendered directly (the decision
			    first, then the terminal end states). Preview and edit modes share the same list;
			    only the per-card affordances differ. */}
      <div className="lk-decision-graph__cards">
        {graph.nodes
          .filter((node) => !(agentRuntime && node.kind === 'terminal'))
          .map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              isEntry={graph.entryNodeId === node.id}
              hasError={nodeHasError(node.id)}
              unreachable={unreachableNodeIds.has(node.id) && node.id !== graph.entryNodeId}
              orphanPorts={orphanPorts}
              preview={preview}
              agentRuntime={agentRuntime}
              nodes={graph.nodes}
              edges={graph.edges}
              availableTools={availableTools}
              destinationName={destinationName}
              onUpdate={updateNode}
              onRemove={canRemoveNode(node) ? () => removeNode(node.id) : undefined}
              onSetEntry={preview ? () => undefined : () => bump({ entryNodeId: node.id })}
              onRoute={routeAnswer}
              onToggleRoute={setRouteEnabled}
              onResetToDefault={onResetToDefault && !preview ? () => setPendingReset(true) : undefined}
              onPlanFollowUpChange={
                agentRuntime && !preview ? (decisionId, planId, mode) => bump(withPlanFollowUp(graph, decisionId, planId, mode)) : undefined
              }
            />
          ))}
      </div>
      <ConfirmDialog
        isOpen={pendingReset}
        title={uiText('decisionFlow.resetEngine')}
        message={uiText('decisionFlow.resetEngineConfirm')}
        variant="primary"
        onCancel={() => setPendingReset(false)}
        onConfirm={() => {
          setPendingReset(false);
          onResetToDefault?.();
        }}
      />
    </section>
  );
}

function NodeCard({
  node,
  isEntry,
  hasError,
  unreachable,
  orphanPorts,
  preview,
  agentRuntime,
  nodes,
  edges,
  availableTools,
  destinationName,
  onUpdate,
  onRemove,
  onSetEntry,
  onRoute,
  onToggleRoute,
  onResetToDefault,
  onPlanFollowUpChange,
}: {
  node: DecisionGraphNode;
  isEntry: boolean;
  hasError: boolean;
  unreachable: boolean;
  orphanPorts: ReadonlySet<string>;
  preview: boolean;
  agentRuntime: boolean;
  nodes: DecisionGraphNode[];
  edges: DecisionGraphEdge[];
  availableTools?: string[];
  destinationName: (id: string) => string;
  onUpdate: (node: DecisionGraphNode) => void;
  onRemove?: () => void;
  onSetEntry: () => void;
  onRoute: (from: string, port: string, to: string) => void;
  onToggleRoute: (from: string, port: string, enabled: boolean) => void;
  onResetToDefault?: () => void;
  onPlanFollowUpChange?: (decisionId: string, planId: string, mode: PlanFollowUp) => void;
}) {
  const variations = answerVariations(node);
  const compactDecision = agentRuntime && node.kind === 'decision';
  return (
    <article
      className="lk-decision-card"
      data-entry={isEntry || undefined}
      data-kind={node.kind}
      data-compact-decision={compactDecision || undefined}
      data-unreachable={unreachable || undefined}
      aria-invalid={hasError || undefined}
      aria-label={uiText('decisionFlow.nodeLabel', {
        kind: node.kind,
        id: node.id,
      })}
    >
      {compactDecision ? null : (
        <header className="lk-decision-card__head">
          <div className="lk-decision-card__badges">
            {isEntry ? <span className="lk-decision-card__entry">{uiText('decisionFlow.entryBadge')}</span> : null}
            <span className="lk-decision-card__kind" data-kind={node.kind}>
              {KIND_BADGE[node.kind]}
            </span>
            <code className="lk-decision-card__id">{node.id}</code>
            {unreachable ? (
              <span className="lk-decision-card__warn" role="note" aria-label={uiText('decisionFlow.warnUnreachable')}>
                ⚠ {uiText('decisionFlow.warnUnreachable')}
              </span>
            ) : null}
          </div>
          {!preview && (onRemove || !isEntry) ? (
            <div className="lk-decision-card__head-actions">
              {!isEntry ? (
                <button type="button" onClick={onSetEntry} title={uiText('decisionFlow.makeEntry')}>
                  {uiText('decisionFlow.setEntry')}
                </button>
              ) : null}
              {onRemove ? (
                <button
                  type="button"
                  className="lk-decision-card__delete lk-decision-card__icon-trash"
                  aria-label={uiText('decisionFlow.deleteStep')}
                  title={uiText('decisionFlow.deleteStep')}
                  onClick={onRemove}
                >
                  <Icon name="Trash" size="sm" />
                </button>
              ) : null}
            </div>
          ) : null}
        </header>
      )}

      {compactDecision ? null : <p className="lk-decision-card__help">{KIND_HELP[node.kind]}</p>}

      {isQuestion(node) ? (
        <QuestionBody node={node} preview={preview} availableTools={availableTools} onUpdate={onUpdate} />
      ) : node.kind === 'group' ? (
        <GroupBody node={node} preview={preview} onUpdate={onUpdate} />
      ) : node.kind === 'decision' ? (
        <DecisionBody
          node={node}
          preview={preview}
          agentRuntime={agentRuntime}
          availableTools={availableTools}
          onUpdate={onUpdate}
          onResetToDefault={onResetToDefault}
          planFollowUpOf={onPlanFollowUpChange ? (planId) => planFollowUp(edges, node.id, planId) : undefined}
          onPlanFollowUpChange={onPlanFollowUpChange ? (planId, mode) => onPlanFollowUpChange(node.id, planId, mode) : undefined}
        />
      ) : node.kind === 'tool' ? (
        <ToolBody node={node} preview={preview} availableTools={availableTools} onUpdate={onUpdate} />
      ) : node.kind === 'terminal' ? (
        <TerminalBody node={node} preview={preview} onUpdate={onUpdate} />
      ) : null}

      {variations.length > 0 && !(agentRuntime && node.kind === 'decision') ? (
        <AnswerRoutes
          node={node}
          variations={variations}
          preview={preview}
          nodes={nodes}
          edges={edges}
          orphanPorts={orphanPorts}
          destinationName={destinationName}
          onRoute={onRoute}
          onToggleRoute={onToggleRoute}
        />
      ) : null}
    </article>
  );
}

/**
 * The core coupling widget: for each possible answer of this node, show
 * "answer → then go to [destination]". Editable inline; preview shows the route
 * as read-only text. This is what removes the "decoupled" feel — every answer
 * visibly leads somewhere.
 */
function AnswerRoutes({
  node,
  variations,
  preview,
  nodes,
  edges,
  orphanPorts,
  destinationName,
  onRoute,
  onToggleRoute,
}: {
  node: DecisionGraphNode;
  variations: AnswerVariation[];
  preview: boolean;
  nodes: DecisionGraphNode[];
  edges: DecisionGraphEdge[];
  orphanPorts: ReadonlySet<string>;
  destinationName: (id: string) => string;
  onRoute: (from: string, port: string, to: string) => void;
  onToggleRoute: (from: string, port: string, enabled: boolean) => void;
}) {
  const routeFor = (port: string) => edges.find((edge) => edge.from === node.id && edge.port === port);
  return (
    <div className="lk-decision-card__answers">
      <h4>{uiText('decisionFlow.answersHeading')}</h4>
      <div className="lk-decision-card__col-headers lk-decision-card__col-headers--answer" aria-hidden="true">
        <span>{uiText('decisionFlow.colAnswer')}</span>
        <span>{uiText('decisionFlow.colDestination')}</span>
      </div>
      <dl className="lk-decision-card__answer-list" aria-label={uiText('decisionFlow.variationsLabel', { id: node.id })}>
        {variations.map((variation) => {
          const route = routeFor(variation.port);
          const connected = Boolean(route);
          const orphan = orphanPorts.has(orphanKey(node.id, variation.port));
          return (
            <div
              key={variation.port}
              className="lk-decision-card__answer"
              data-connected={connected || undefined}
              data-disabled={route && !route.enabled ? true : undefined}
              data-orphan={orphan || undefined}
            >
              <dt>
                <span className="lk-decision-card__answer-label">{variation.label}</span>
                {variation.tag ? <span className="lk-decision-card__answer-tag">{variation.tag}</span> : null}
                {orphan ? (
                  <span className="lk-decision-card__answer-warn" role="note" aria-label={uiText('decisionFlow.warnOrphanPort')}>
                    ⚠ {uiText('decisionFlow.warnOrphanPort')}
                  </span>
                ) : null}
                {variation.detail ? <small>{variation.detail}</small> : null}
              </dt>
              <dd>
                <span className="lk-decision-card__arrow" aria-hidden="true">
                  {uiText('decisionFlow.answerThenGoTo')} →
                </span>
                {preview ? (
                  <span className="lk-decision-card__answer-dest">
                    {route
                      ? `${destinationName(route.to)}${route.enabled ? '' : uiText('decisionFlow.disabledSuffix')}`
                      : uiText('decisionFlow.answerNoDestination')}
                  </span>
                ) : (
                  <span className="lk-decision-card__answer-controls">
                    <select
                      aria-label={uiText('decisionFlow.answerDestinationLabel', { answer: variation.label, id: node.id })}
                      value={route?.to ?? ''}
                      onChange={(event) => onRoute(node.id, variation.port, event.currentTarget.value)}
                    >
                      <option value="">{uiText('decisionFlow.answerNoDestination')}</option>
                      {nodes
                        .filter((candidate) => candidate.id !== node.id)
                        .map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {destinationName(candidate.id)}
                          </option>
                        ))}
                    </select>
                    {route ? (
                      <label className="lk-decision-card__answer-enabled">
                        <input
                          type="checkbox"
                          aria-label={uiText('decisionFlow.answerDisableLabel', { answer: variation.label, id: node.id })}
                          checked={route.enabled}
                          onChange={(event) => onToggleRoute(node.id, variation.port, event.target.checked)}
                        />
                        {uiText('decisionFlow.enabled')}
                      </label>
                    ) : null}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function QuestionBody({
  node,
  preview,
  availableTools,
  onUpdate,
}: {
  node: QuestionNode;
  preview: boolean;
  availableTools?: string[];
  onUpdate: (node: DecisionGraphNode) => void;
}) {
  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__prompt">{node.prompt}</p>
        {node.kind === 'noul' ? (
          <p className="lk-decision-card__meta">
            {uiText('decisionFlow.trueThreshold')}: {node.threshold}
          </p>
        ) : null}
        {node.kind === 'choice' ? (
          <ul className="lk-decision-card__meta-list">
            {node.options.map((option) => (
              <li key={option.id}>
                <code>{option.id}</code> — {option.description}
              </li>
            ))}
            {node.sources.length ? (
              <li className="lk-decision-card__meta-sources">
                {uiText('decisionFlow.dynamicOptions')}: {node.sources.map(label).join(', ')}
              </li>
            ) : null}
          </ul>
        ) : null}
        {node.kind === 'score' ? (
          <ul className="lk-decision-card__meta-list">
            {node.legend.map((item) => (
              <li key={item.id}>
                <code>{item.id}</code> — {item.label} = {item.value}
              </li>
            ))}
            {node.ranges.map((range) => (
              <li key={`range.${range.id}`}>
                <code>{range.id}</code>: {range.minimum} … {range.maximum}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    );
  }
  return (
    <div className="lk-decision-card__body">
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.questionText')}
        <textarea
          aria-label={uiText('decisionFlow.questionPrompt')}
          value={node.prompt}
          rows={2}
          onInput={(event) => onUpdate({ ...node, prompt: event.currentTarget.value })}
        />
      </label>
      <div className="lk-decision-card__row">
        <label className="lk-decision-card__inline-field">
          {uiText('decisionFlow.order')}
          <input
            aria-label={uiText('decisionFlow.questionOrder')}
            type="number"
            min={0}
            max={1000}
            value={node.order}
            onInput={(event) => onUpdate({ ...node, order: Number(event.currentTarget.value) })}
          />
        </label>
        <label className="lk-decision-card__checkbox">
          <input
            type="checkbox"
            aria-label={uiText('decisionFlow.questionEnabled')}
            checked={node.enabled}
            onChange={(event) => onUpdate({ ...node, enabled: event.target.checked })}
          />
          {uiText('decisionFlow.enabled')}
        </label>
      </div>
      <div className="lk-decision-card__row lk-decision-card__group-fields">
        <label className="lk-decision-card__inline-field">
          {uiText('decisionFlow.groupField')}
          <input
            aria-label={uiText('decisionFlow.groupField')}
            value={node.groupId ?? ''}
            placeholder={uiText('decisionFlow.placeholderId')}
            onInput={(event) => {
              const value = event.currentTarget.value.trim();
              onUpdate({ ...node, groupId: value ? value : undefined });
            }}
          />
        </label>
        <label className="lk-decision-card__inline-field">
          {uiText('decisionFlow.groupOrderField')}
          <input
            aria-label={uiText('decisionFlow.groupOrderField')}
            type="number"
            min={0}
            max={1000}
            value={node.groupOrder ?? ''}
            onInput={(event) => {
              const raw = event.currentTarget.value;
              onUpdate({
                ...node,
                groupOrder: raw === '' ? undefined : Number(raw),
              });
            }}
          />
        </label>
        <span className="lk-decision-card__group-help">{uiText('decisionFlow.groupFieldHelp')}</span>
      </div>
      {node.kind === 'noul' ? <NoulFields node={node} onUpdate={onUpdate} /> : null}
      {node.kind === 'choice' ? <ChoiceFields node={node} onUpdate={onUpdate} availableTools={availableTools} /> : null}
      {node.kind === 'score' ? <ScoreFields node={node} onUpdate={onUpdate} /> : null}
    </div>
  );
}

function NoulFields({ node, onUpdate }: { node: Extract<DecisionGraphNode, { kind: 'noul' }>; onUpdate: (node: DecisionGraphNode) => void }) {
  return (
    <label className="lk-decision-card__inline-field">
      {uiText('decisionFlow.trueThreshold')}
      <input
        aria-label={uiText('decisionFlow.trueThreshold')}
        type="number"
        min={0}
        max={1}
        step={0.01}
        value={node.threshold}
        onInput={(event) => onUpdate({ ...node, threshold: Number(event.currentTarget.value) })}
      />
    </label>
  );
}

type ChoiceOption = { id: string; description: string };
type ScoreLegendItem = { id: string; label: string; value: number };
type ScoreRange = { id: string; minimum: number; maximum: number };

/**
 * Shared per-option editor: one row per choice option (id + description + trash),
 * plus an "add option" button. Reused by both the standalone choice question
 * (ChoiceFields) and the decision's inline choice question (DecisionQuestionRow),
 * so options are always edited field-by-field — never a colon/newline textarea.
 */
function ChoiceOptionsEditor({ options, onChange }: { options: ChoiceOption[]; onChange: (options: ChoiceOption[]) => void }) {
  const updateOption = (index: number, patch: Partial<ChoiceOption>) =>
    onChange(options.map((option, current) => (current === index ? { ...option, ...patch } : option)));
  return (
    <div className="lk-decision-card__options">
      <div className="lk-decision-card__col-headers lk-decision-card__col-headers--option" aria-hidden="true">
        <span>{uiText('decisionFlow.colChoiceId')}</span>
        <span>{uiText('decisionFlow.colChoiceDescription')}</span>
        <span className="lk-decision-card__col-headers-spacer" />
      </div>
      {options.map((option, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited (may be empty/duplicate transiently).
          key={`${option.id}.${index}`}
          className="lk-decision-card__option-row"
        >
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.choiceOptionId')}</span>
            <input
              aria-label={uiText('decisionFlow.choiceOptionId')}
              value={option.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) => updateOption(index, { id: event.currentTarget.value.trim() })}
            />
          </label>
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.choiceOptionDescription')}</span>
            <input
              aria-label={uiText('decisionFlow.choiceOptionDescription')}
              value={option.description}
              placeholder={uiText('decisionFlow.placeholderDescription')}
              onInput={(event) => updateOption(index, { description: event.currentTarget.value })}
            />
          </label>
          <button
            type="button"
            className="lk-decision-card__row-trash"
            aria-label={uiText('decisionFlow.removeChoiceOption', {
              id: option.id,
            })}
            onClick={() => onChange(options.filter((_, current) => current !== index))}
          >
            <Icon name="Trash" size="sm" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="lk-decision-card__add-row"
        onClick={() => onChange([...options, { id: `option${options.length + 1}`, description: '' }])}
      >
        {uiText('decisionFlow.addChoiceOption')}
      </button>
    </div>
  );
}

/** Shared per-item legend editor (id + label + value), one row each + trash + add. */
function ScoreLegendEditor({ legend, onChange }: { legend: ScoreLegendItem[]; onChange: (legend: ScoreLegendItem[]) => void }) {
  const updateItem = (index: number, patch: Partial<ScoreLegendItem>) =>
    onChange(legend.map((item, current) => (current === index ? { ...item, ...patch } : item)));
  return (
    <div className="lk-decision-card__ranges">
      <div className="lk-decision-card__col-headers lk-decision-card__col-headers--legend" aria-hidden="true">
        <span>{uiText('decisionFlow.colLegendId')}</span>
        <span>{uiText('decisionFlow.colLegendLabel')}</span>
        <span>{uiText('decisionFlow.colLegendValue')}</span>
        <span className="lk-decision-card__col-headers-spacer" />
      </div>
      {legend.map((item, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
          key={`${item.id}.${index}`}
          className="lk-decision-card__range-row"
        >
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.scoreLegendId')}</span>
            <input
              aria-label={uiText('decisionFlow.scoreLegendId')}
              value={item.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) => updateItem(index, { id: event.currentTarget.value.trim() })}
            />
          </label>
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.scoreLegendLabel')}</span>
            <input
              aria-label={uiText('decisionFlow.scoreLegendLabel')}
              value={item.label}
              placeholder={uiText('decisionFlow.placeholderDescription')}
              onInput={(event) => updateItem(index, { label: event.currentTarget.value })}
            />
          </label>
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.scoreLegendValue')}</span>
            <input
              aria-label={uiText('decisionFlow.scoreLegendValue')}
              type="number"
              step={0.01}
              value={item.value}
              onInput={(event) => updateItem(index, { value: Number(event.currentTarget.value) })}
            />
          </label>
          <button
            type="button"
            className="lk-decision-card__row-trash"
            aria-label={uiText('decisionFlow.removeScoreLegend', {
              id: item.id,
            })}
            onClick={() => onChange(legend.filter((_, current) => current !== index))}
          >
            <Icon name="Trash" size="sm" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="lk-decision-card__add-row"
        onClick={() =>
          onChange([
            ...legend,
            {
              id: `level${legend.length + 1}`,
              label: '',
              value: legend.length,
            },
          ])
        }
      >
        {uiText('decisionFlow.addScoreLegend')}
      </button>
    </div>
  );
}

/** Shared per-range editor (id + min + max), one row each + trash + add. */
function ScoreRangesEditor({ ranges, onChange }: { ranges: ScoreRange[]; onChange: (ranges: ScoreRange[]) => void }) {
  const updateRange = (index: number, patch: Partial<ScoreRange>) =>
    onChange(ranges.map((range, current) => (current === index ? { ...range, ...patch } : range)));
  return (
    <div className="lk-decision-card__ranges">
      <div className="lk-decision-card__col-headers lk-decision-card__col-headers--range" aria-hidden="true">
        <span>{uiText('decisionFlow.colRangeId')}</span>
        <span>{uiText('decisionFlow.colRangeMin')}</span>
        <span>{uiText('decisionFlow.colRangeMax')}</span>
        <span className="lk-decision-card__col-headers-spacer" />
      </div>
      {ranges.map((range, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
          key={`${range.id}.${index}`}
          className="lk-decision-card__range-row"
        >
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.scoreRangeId')}</span>
            <input
              aria-label={uiText('decisionFlow.scoreRangeId')}
              value={range.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) => updateRange(index, { id: event.currentTarget.value.trim() })}
            />
          </label>
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.scoreRangeMin')}</span>
            <input
              aria-label={uiText('decisionFlow.scoreRangeMin')}
              type="number"
              step={0.01}
              value={range.minimum}
              onInput={(event) =>
                updateRange(index, {
                  minimum: Number(event.currentTarget.value),
                })
              }
            />
          </label>
          <label className="lk-decision-card__field-inline">
            <span className="lk-sr-only">{uiText('decisionFlow.scoreRangeMax')}</span>
            <input
              aria-label={uiText('decisionFlow.scoreRangeMax')}
              type="number"
              step={0.01}
              value={range.maximum}
              onInput={(event) =>
                updateRange(index, {
                  maximum: Number(event.currentTarget.value),
                })
              }
            />
          </label>
          <button
            type="button"
            className="lk-decision-card__row-trash"
            aria-label={uiText('decisionFlow.removeScoreRange', {
              id: range.id,
            })}
            onClick={() => onChange(ranges.filter((_, current) => current !== index))}
          >
            <Icon name="Trash" size="sm" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="lk-decision-card__add-row"
        onClick={() => onChange([...ranges, { id: `range${ranges.length + 1}`, minimum: 0, maximum: 1 }])}
      >
        {uiText('decisionFlow.addScoreRange')}
      </button>
    </div>
  );
}

function DynamicCatalogsEditor({
  sources,
  onChangeSources,
  availableTools,
  compact,
  nestedInChoice,
  sourceAriaLabel,
}: {
  sources: ChoiceNode['sources'];
  onChangeSources: (sources: ChoiceNode['sources']) => void;
  availableTools?: string[];
  compact?: boolean;
  nestedInChoice?: boolean;
  sourceAriaLabel: (source: (typeof DECISION_QUESTION_SOURCE_KINDS)[number]) => string;
}) {
  const enabledCount = sources.length;
  const catalogGrid = (
    <div className="lk-decision-card__catalogs">
      {!compact ? <span className="lk-decision-card__catalogs-help">{uiText('decisionFlow.dynamicCatalogsHelp')}</span> : null}
      {DECISION_QUESTION_SOURCE_KINDS.filter((source) => source !== 'schema_arguments').map((source) => {
        const checked = sources.includes(source);
        return (
          <label key={source} className="lk-decision-card__source-card" data-checked={checked || undefined}>
            <input
              type="checkbox"
              aria-label={sourceAriaLabel(source)}
              checked={checked}
              onChange={(event) => onChangeSources(event.target.checked ? [...sources, source] : sources.filter((item) => item !== source))}
            />
            <span className="lk-decision-card__source-body">
              <span className="lk-decision-card__source-title-row">
                <span className="lk-decision-card__source-title">{label(source)}</span>
                <InlineInfoTip label={sourceDescription(source)} />
              </span>
              {compact ? null : <span className="lk-decision-card__source-desc">{sourceDescription(source)}</span>}
            </span>
          </label>
        );
      })}
    </div>
  );

  const catalogs = compact ? (
    nestedInChoice ? (
      <details className="lk-decision-card__catalogs-details lk-decision-card__catalogs-details--nested">
        <summary className="lk-decision-card__catalogs-summary">
          <span>{uiText('decisionFlow.dynamicCatalogsTitle')}</span>
          <span className="lk-decision-card__catalogs-summary-count">
            {uiText('decisionFlow.dynamicCatalogsEnabledCount', {
              count: enabledCount,
            })}
          </span>
        </summary>
        {catalogGrid}
      </details>
    ) : (
      <details className="lk-decision-card__catalogs-details">
        <summary className="lk-decision-card__catalogs-summary">
          <span>{uiText('decisionFlow.dynamicCatalogsTitle')}</span>
          <span className="lk-decision-card__catalogs-summary-count">
            {uiText('decisionFlow.dynamicCatalogsEnabledCount', {
              count: enabledCount,
            })}
          </span>
        </summary>
        {catalogGrid}
      </details>
    )
  ) : (
    <>
      <span className="lk-decision-card__catalogs-title">{uiText('decisionFlow.dynamicCatalogsTitle')}</span>
      {catalogGrid}
    </>
  );

  return (
    <>
      {catalogs}
      {availableTools && sources.includes('authorized_tools') && availableTools.length === 0 ? (
        <p role="note" className="lk-decision-card__meta">
          {uiText('decisionFlow.dynamicOptions')}
        </p>
      ) : null}
    </>
  );
}

function ChoiceFields({ node, onUpdate, availableTools }: { node: ChoiceNode; onUpdate: (node: DecisionGraphNode) => void; availableTools?: string[] }) {
  const setOptions = (options: ChoiceNode['options']) => onUpdate({ ...node, options });
  return (
    <fieldset className="lk-decision-card__group">
      <legend>{uiText('decisionFlow.choiceOptions')}</legend>
      <ChoiceOptionsEditor options={node.options} onChange={setOptions} />
      <DynamicCatalogsEditor
        sources={node.sources}
        onChangeSources={(next) => onUpdate({ ...node, sources: next })}
        availableTools={availableTools}
        sourceAriaLabel={(source) => uiText('decisionFlow.sourceKind', { kind: source })}
      />
    </fieldset>
  );
}

function ScoreFields({ node, onUpdate }: { node: ScoreNode; onUpdate: (node: DecisionGraphNode) => void }) {
  return (
    <fieldset className="lk-decision-card__group">
      <legend>{uiText('decisionFlow.scoreConfig')}</legend>
      <div className="lk-decision-card__score-section">
        <h5>{uiText('decisionFlow.scoreLegend')}</h5>
        <p className="lk-decision-card__group-help">{uiText('decisionFlow.scoreLegendHint')}</p>
        <ScoreLegendEditor legend={node.legend} onChange={(legend) => onUpdate({ ...node, legend })} />
      </div>
      <p className="lk-decision-card__group-help">{uiText('decisionFlow.scoreRangesMovedHint')}</p>
    </fieldset>
  );
}

function ToolBody({
  node,
  preview,
  availableTools,
  onUpdate,
}: {
  node: ToolNode;
  preview: boolean;
  availableTools?: string[];
  onUpdate: (node: DecisionGraphNode) => void;
}) {
  const listId = useId();
  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__meta">
          {uiText('decisionFlow.toolId')}: <code>{node.toolId}</code> · {uiText('decisionFlow.argumentSource')}: {node.argumentSource}
          {node.selectedCandidate ? ` · ${uiText('decisionFlow.selectedToolHelp')}` : ''}
        </p>
      </section>
    );
  }
  return (
    <div className="lk-decision-card__body">
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.toolId')}
        <input
          aria-label={uiText('decisionFlow.toolId')}
          list={listId}
          value={node.toolId}
          onInput={(event) => onUpdate({ ...node, toolId: event.currentTarget.value })}
        />
      </label>
      <datalist id={listId}>
        {availableTools?.map((tool) => (
          <option key={tool} value={tool} />
        ))}
      </datalist>
      {node.selectedCandidate ? (
        <p className="lk-decision-card__meta">{uiText('decisionFlow.selectedToolHelp')}</p>
      ) : availableTools && !availableTools.includes(node.toolId) ? (
        <p role="alert">{uiText('decisionFlow.unavailableTool', { id: node.toolId })}</p>
      ) : null}
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.argumentSource')}
        <select
          aria-label={uiText('decisionFlow.toolArgumentSource')}
          value={node.argumentSource}
          onChange={(event) =>
            onUpdate({
              ...node,
              argumentSource: event.currentTarget.value as ToolNode['argumentSource'],
            })
          }
        >
          {(['fixed', 'schema_choice', 'user_input', 'prior_result', 'prior_result_item'] as const).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {node.argumentSource === 'prior_result_item' ? <p className="lk-decision-card__meta">{uiText('decisionFlow.priorResultItemArgumentHelp')}</p> : null}
      {node.argumentSource === 'fixed' ? (
        <label className="lk-decision-card__field">
          {uiText('decisionFlow.argumentsJson')}
          <textarea
            aria-label={uiText('decisionFlow.toolArguments')}
            defaultValue={JSON.stringify(node.arguments ?? {}, null, 2)}
            onInput={(event) => {
              try {
                onUpdate({
                  ...node,
                  arguments: JSON.parse(event.currentTarget.value) as Record<string, unknown>,
                });
              } catch {
                /* Keep incomplete JSON in the field until valid. */
              }
            }}
          />
        </label>
      ) : null}
    </div>
  );
}

/**
 * Editor for a single-call `group` node: N sub-questions (members) of mixed types,
 * all sent to the model in ONE provider call. Each member has its own id, type, and
 * prompt, plus per-type fields (threshold / options / ranges). A clear notice states
 * that every question in the group goes in one call. Members are pure questions — a
 * choice member has fixed options only (no dynamic catalogs), matching the schema.
 */
function GroupBody({ node, preview, onUpdate }: { node: GroupNode; preview: boolean; onUpdate: (node: DecisionGraphNode) => void }) {
  const members = node.members;
  const setMembers = (next: GroupNode['members']) => onUpdate({ ...node, members: next });
  const updateMember = (index: number, member: GroupNode['members'][number]) => setMembers(members.map((item, current) => (current === index ? member : item)));
  const newMember = (kind: 'choice' | 'noul' | 'score', index: number): GroupNode['members'][number] => {
    const id = `q${index + 1}`;
    if (kind === 'noul') return { id, kind, prompt: 'Is this true?', threshold: 0.8 };
    if (kind === 'score')
      return {
        id,
        kind,
        prompt: 'How strong is this signal?',
        legend: [
          { id: 'low', label: 'Low', value: 0 },
          { id: 'high', label: 'High', value: 1 },
        ],
        ranges: [
          { id: 'low', minimum: 0, maximum: 0.5 },
          { id: 'high', minimum: 0.500001, maximum: 1 },
        ],
      };
    return {
      id,
      kind,
      prompt: 'Which option?',
      options: [{ id: 'option', description: 'Option' }],
      sources: [...DEFAULT_CHOICE_QUESTION_SOURCES],
    };
  };

  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__meta">{uiText('decisionFlow.groupCallHint')}</p>
        <ul className="lk-decision-card__meta-list">
          {members.map((member) => (
            <li key={member.id}>
              <code>{member.id}</code> —{' '}
              {uiText('decisionFlow.groupMemberLabel', {
                id: member.id,
                kind: member.kind,
              })}
              : {member.prompt}
            </li>
          ))}
        </ul>
      </section>
    );
  }
  return (
    <div className="lk-decision-card__body">
      <p className="lk-decision-card__meta" role="note" aria-label={uiText('decisionFlow.groupCallHint')}>
        ⓘ {uiText('decisionFlow.groupCallHint')}
      </p>
      <div className="lk-decision-card__row lk-decision-card__group-fields">
        <label className="lk-decision-card__inline-field">
          {uiText('decisionFlow.order')}
          <input
            aria-label={uiText('decisionFlow.questionOrder')}
            type="number"
            min={0}
            max={1000}
            value={node.order}
            onInput={(event) => onUpdate({ ...node, order: Number(event.currentTarget.value) })}
          />
        </label>
        <label className="lk-decision-card__checkbox">
          <input
            type="checkbox"
            aria-label={uiText('decisionFlow.questionEnabled')}
            checked={node.enabled}
            onChange={(event) => onUpdate({ ...node, enabled: event.target.checked })}
          />
          {uiText('decisionFlow.enabled')}
        </label>
      </div>
      <fieldset className="lk-decision-card__group">
        <legend>{uiText('decisionFlow.groupMembersHeading')}</legend>
        {members.map((member, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
          <div key={`member.${index}`} className="lk-decision-card__member-row">
            <input
              aria-label={uiText('decisionFlow.groupMemberId')}
              value={member.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) =>
                updateMember(index, {
                  ...member,
                  id: event.currentTarget.value.trim(),
                })
              }
            />
            <select
              aria-label={uiText('decisionFlow.groupMemberKind')}
              value={member.kind}
              onChange={(event) => updateMember(index, newMember(event.currentTarget.value as 'choice' | 'noul' | 'score', index))}
            >
              <option value="choice">{KIND_BADGE.choice}</option>
            </select>
            <textarea
              aria-label={uiText('decisionFlow.groupMemberPrompt')}
              value={member.prompt}
              rows={1}
              onInput={(event) =>
                updateMember(index, {
                  ...member,
                  prompt: event.currentTarget.value,
                })
              }
            />
            {member.kind === 'noul' ? (
              <input
                aria-label={uiText('decisionFlow.trueThreshold')}
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={member.threshold}
                onInput={(event) =>
                  updateMember(index, {
                    ...member,
                    threshold: Number(event.currentTarget.value),
                  })
                }
              />
            ) : null}
            {member.kind === 'choice' ? (
              <textarea
                aria-label={uiText('decisionFlow.choiceOptions')}
                value={member.options.map((option) => `${option.id}: ${option.description}`).join('\n')}
                onInput={(event) =>
                  updateMember(index, {
                    ...member,
                    options: event.currentTarget.value
                      .split('\n')
                      .filter(Boolean)
                      .map((line) => {
                        const [optionId, ...description] = line.split(':');
                        return {
                          id: optionId.trim(),
                          description: description.join(':').trim(),
                        };
                      }),
                  })
                }
              />
            ) : null}
            {member.kind === 'score' ? (
              <textarea
                aria-label={uiText('decisionFlow.scoreRanges')}
                value={member.ranges.map((range) => `${range.id}: ${range.minimum}: ${range.maximum}`).join('\n')}
                onInput={(event) =>
                  updateMember(index, {
                    ...member,
                    ranges: event.currentTarget.value
                      .split('\n')
                      .filter(Boolean)
                      .map((line) => {
                        const [rangeId, minimum, maximum] = line.split(':');
                        return {
                          id: rangeId.trim(),
                          minimum: Number(minimum),
                          maximum: Number(maximum),
                        };
                      }),
                  })
                }
              />
            ) : null}
            <button
              type="button"
              aria-label={uiText('decisionFlow.removeGroupMember', {
                id: member.id,
              })}
              onClick={() => setMembers(members.filter((_, current) => current !== index))}
            >
              ✕
            </button>
          </div>
        ))}
        {members.length < 8 ? (
          <button type="button" className="lk-decision-card__add-row" onClick={() => setMembers([...members, newMember('choice', members.length)])}>
            {uiText('decisionFlow.addGroupMember')}
          </button>
        ) : null}
      </fieldset>
    </div>
  );
}

const ARG_SOURCE_KINDS = ['fixed', 'fromQuestionChoice', 'fromQuestionScore', 'fromPriorResult', 'fromUserInput'] as const;
const CONDITION_KINDS = ['noulAtLeast', 'scoreAtLeast', 'choiceIs', 'confidenceAtLeast'] as const;

const argSourceLabel = (kind: DecisionGraphArgSource['kind']): string => {
  switch (kind) {
    case 'fixed':
      return uiText('decisionFlow.decisionArgFixed');
    case 'fromQuestionChoice':
      return uiText('decisionFlow.decisionArgFromChoice');
    case 'fromQuestionScore':
      return uiText('decisionFlow.decisionArgFromScore');
    case 'fromPriorResult':
      return uiText('decisionFlow.decisionArgFromPrior');
    case 'fromUserInput':
      return uiText('decisionFlow.decisionArgFromUser');
  }
};
const conditionKindLabel = (kind: DecisionGraphCondition['kind']): string => {
  switch (kind) {
    case 'noulAtLeast':
      return uiText('decisionFlow.decisionCondKindNoul');
    case 'scoreAtLeast':
      return uiText('decisionFlow.decisionCondKindScore');
    case 'choiceIs':
      return uiText('decisionFlow.decisionCondKindChoice');
    case 'confidenceAtLeast':
      return uiText('decisionFlow.decisionCondKindConfidence');
  }
};

/** A blank arg source of the requested kind, matching the schema shape. */
function newArgSource(kind: DecisionGraphArgSource['kind'], questions: DecisionGraphQuestion[]): DecisionGraphArgSource {
  if (kind === 'fromQuestionChoice')
    return {
      kind,
      questionId: questions.find((question) => question.kind === 'choice')?.id ?? '',
    };
  if (kind === 'fromQuestionScore')
    return {
      kind,
      questionId: questions.find((question) => question.kind === 'score')?.id ?? '',
    };
  if (kind === 'fromPriorResult') return { kind };
  if (kind === 'fromUserInput') return { kind };
  return { kind: 'fixed', value: '' };
}

/** A blank condition of the requested kind, defaulting its question to a compatible one. */
function newCondition(kind: DecisionGraphCondition['kind'], questions: DecisionGraphQuestion[]): DecisionGraphCondition {
  const firstOfKind = (target: DecisionGraphQuestion['kind']) => questions.find((question) => question.kind === target)?.id ?? '';
  if (kind === 'noulAtLeast') return { kind, questionId: firstOfKind('noul'), threshold: 0.7 };
  if (kind === 'scoreAtLeast') return { kind, questionId: firstOfKind('score'), level: 0.5 };
  if (kind === 'choiceIs') {
    const choice = questions.find((question) => question.kind === 'choice');
    return {
      kind,
      questionId: choice?.id ?? '',
      optionId: choice?.kind === 'choice' ? (choice.options[0]?.id ?? '') : '',
    };
  }
  return {
    kind,
    questionId: questions.find((question) => question.kind === 'choice' || question.kind === 'score')?.id ?? '',
    threshold: 0.7,
  };
}

/**
 * A first, schema-valid condition for a freshly added gate/route: pick a condition kind
 * whose required question type actually exists (noul → noulAtLeast, else choice →
 * choiceIs, else score → scoreAtLeast), so "add route/condition" never yields an invalid
 * condition referencing a missing question type.
 */
function defaultCondition(questions: DecisionGraphQuestion[]): DecisionGraphCondition {
  if (questions.some((question) => question.kind === 'noul')) return newCondition('noulAtLeast', questions);
  if (questions.some((question) => question.kind === 'choice')) return newCondition('choiceIs', questions);
  if (questions.some((question) => question.kind === 'score')) return newCondition('scoreAtLeast', questions);
  return newCondition('noulAtLeast', questions);
}

/** Derive router ranges from score legend levels (runtime hides the separate ranges editor). */
function scoreLegendToRanges(legend: ScoreLegendItem[]): ScoreRange[] {
  if (legend.length === 0) return [{ id: 'level1', minimum: 0, maximum: 1 }];
  const sorted = [...legend].sort((left, right) => left.value - right.value);
  return sorted.map((item, index) => {
    const prev = index === 0 ? sorted[0].value : sorted[index - 1].value;
    const next = index === sorted.length - 1 ? sorted[index].value : sorted[index + 1].value;
    const minimum = index === 0 ? prev - 1 : (prev + item.value) / 2 + 0.000001;
    const maximum = index === sorted.length - 1 ? next + 1 : (item.value + next) / 2;
    return { id: item.id, minimum, maximum };
  });
}

function isCompositeQuestionPort(port: string): boolean {
  if (port === 'error' || port === 'abstain') return false;
  if (port.startsWith('route:') || port.startsWith('plan:')) return false;
  return port.includes(':');
}

function conditionsFromCompositePort(port: string, questions: DecisionGraphQuestion[]): DecisionGraphCondition[] | null {
  const separator = port.indexOf(':');
  if (separator <= 0) return null;
  const questionId = port.slice(0, separator);
  const answerPort = port.slice(separator + 1);
  const question = questions.find((item) => item.id === questionId);
  if (!question || answerPort === 'error' || answerPort === 'abstain') return null;
  if (question.kind === 'choice') return [{ kind: 'choiceIs', questionId, optionId: answerPort }];
  if (question.kind === 'noul' && answerPort === 'match') return [{ kind: 'noulAtLeast', questionId, threshold: question.threshold }];
  if (question.kind === 'score') {
    const range = question.ranges.find((item) => item.id === answerPort);
    if (range) return [{ kind: 'scoreAtLeast', questionId, level: range.minimum }];
  }
  return null;
}

/** When assembly routes take over, map legacy composite edges into IF rules + `route:<id>` edges. */
function migrateCompositeEdgesToRoutes(node: DecisionNode, edges: DecisionGraphEdge[]): { node: DecisionNode; edges: DecisionGraphEdge[] } {
  const composite = edges.filter((edge) => edge.from === node.id && isCompositeQuestionPort(edge.port));
  if (composite.length === 0) return { node, edges };

  const existing = node.assembly?.routes ?? [];
  const routeIds = new Set(existing.map((route) => route.id));
  let nextIndex = existing.length;
  const migratedRoutes = [...existing];
  let nextEdges = edges.filter((edge) => !(edge.from === node.id && isCompositeQuestionPort(edge.port)));

  for (const edge of composite) {
    const when = conditionsFromCompositePort(edge.port, node.questions);
    if (!when) continue;
    let routeId = `when${nextIndex + 1}`;
    while (routeIds.has(routeId)) routeId = `when${++nextIndex + 1}`;
    routeIds.add(routeId);
    nextIndex += 1;
    migratedRoutes.push({ id: routeId, when, to: routeId });
    nextEdges = nextEdges.filter((item) => !(item.from === node.id && item.port === `route:${routeId}`));
    nextEdges.push({
      id: newId('edge'),
      from: node.id,
      port: `route:${routeId}`,
      to: edge.to,
      priority: edge.priority,
      enabled: edge.enabled,
    });
  }

  return {
    node: {
      ...node,
      assembly: {
        ...node.assembly,
        toolPlans: node.assembly?.toolPlans,
        routes: migratedRoutes,
      },
    },
    edges: nextEdges,
  };
}

function reconcileDecisionAssemblyEdges(graph: DecisionGraphV1, node: DecisionNode): DecisionGraphV1 {
  const routes = node.assembly?.routes ?? [];
  if (routes.length === 0) {
    return {
      ...graph,
      nodes: graph.nodes.map((item) => (item.id === node.id ? node : item)),
    };
  }

  let edges = graph.edges.filter((edge) => !(edge.from === node.id && isCompositeQuestionPort(edge.port)));
  const routePorts = new Set(routes.map((route) => `route:${route.id}`));
  edges = edges.filter((edge) => edge.from !== node.id || !edge.port.startsWith('route:') || routePorts.has(edge.port));

  const defaultTerminal =
    graph.nodes.find((item) => item.kind === 'terminal' && item.result === 'blocked')?.id ??
    graph.nodes.find((item) => item.kind === 'terminal')?.id ??
    'blocked';

  for (const [index, route] of routes.entries()) {
    const port = `route:${route.id}`;
    const existing = edges.find((edge) => edge.from === node.id && edge.port === port);
    if (!existing) {
      edges.push({
        id: newId('edge'),
        from: node.id,
        port,
        to: defaultTerminal,
        priority: index,
        enabled: true,
      });
    }
  }

  return {
    ...graph,
    nodes: graph.nodes.map((item) => (item.id === node.id ? node : item)),
    edges,
  };
}

function applyDecisionNodeUpdate(graph: DecisionGraphV1, node: DecisionGraphDecisionNode): DecisionGraphV1 {
  let decision = node;
  let edges = graph.edges;
  if ((decision.assembly?.routes?.length ?? 0) > 0) {
    const hasComposite = edges.some((edge) => edge.from === decision.id && isCompositeQuestionPort(edge.port));
    if (hasComposite) {
      ({ node: decision, edges } = migrateCompositeEdgesToRoutes(decision, edges));
    }
  }
  return reconcileDecisionAssemblyEdges({ ...graph, edges }, decision);
}

/**
 * Runtime has no edge editor: every tool plan loops back into the decision (success and error)
 * so the model sees the new observation and picks the next step, and a decision error/abstain
 * ends blocked. Edges of removed plans are dropped.
 */
function reconcileRuntimeLoopEdges(graph: DecisionGraphV1, node: DecisionNode): DecisionGraphV1 {
  const planIds = new Set((node.assembly?.toolPlans ?? []).map((plan) => plan.id));
  const edges = graph.edges.filter((edge) => {
    if (edge.from !== node.id || !edge.port.startsWith('plan:')) return true;
    return planIds.has(edge.port.split(':')[1] ?? '');
  });
  const blocked =
    graph.nodes.find((item) => item.kind === 'terminal' && item.result === 'blocked')?.id ?? graph.nodes.find((item) => item.kind === 'terminal')?.id;
  const ensure = (port: string, to: string | undefined) => {
    if (!to || edges.some((edge) => edge.from === node.id && edge.port === port)) return;
    edges.push({
      id: newId('edge'),
      from: node.id,
      port,
      to,
      priority: edges.length,
      enabled: true,
    });
  };
  for (const planId of planIds) {
    ensure(`plan:${planId}:success`, deliverTerminalId(graph) ?? node.id);
    ensure(`plan:${planId}:error`, node.id);
  }
  ensure('error', blocked);
  ensure('abstain', blocked);
  return { ...graph, edges };
}

const DELIVER_TERMINAL: DecisionGraphNode = {
  id: 'deliver_result',
  kind: 'terminal',
  result: 'completed',
  selectedCandidate: 'prior_result',
  reason: 'Entregar o resultado da Tool executada.',
};

function deliverTerminalId(graph: DecisionGraphV1): string | undefined {
  return graph.nodes.find((item) => item.kind === 'terminal' && item.selectedCandidate === 'prior_result')?.id;
}

/** What a runtime tool plan does after a successful run: deliver its result, or ask the Engine again. */
type PlanFollowUp = 'deliver' | 'loop';

function planFollowUp(edges: DecisionGraphEdge[], decisionId: string, planId: string): PlanFollowUp {
  const edge = edges.find((item) => item.from === decisionId && item.port === `plan:${planId}:success`);
  return edge?.to === decisionId ? 'loop' : 'deliver';
}

function withPlanFollowUp(graph: DecisionGraphV1, decisionId: string, planId: string, mode: PlanFollowUp): Partial<DecisionGraphV1> {
  const existing = deliverTerminalId(graph);
  const nodes = mode === 'deliver' && !existing ? [...graph.nodes, DELIVER_TERMINAL] : graph.nodes;
  const to = mode === 'loop' ? decisionId : (existing ?? DELIVER_TERMINAL.id);
  const port = `plan:${planId}:success`;
  const edges = graph.edges.some((edge) => edge.from === decisionId && edge.port === port)
    ? graph.edges.map((edge) => (edge.from === decisionId && edge.port === port ? { ...edge, to } : edge))
    : [...graph.edges, { id: newId('edge'), from: decisionId, port, to, priority: graph.edges.length, enabled: true }];
  return { nodes, edges };
}

/** A blank decision question of the requested type (used by "add question"). */
function newDecisionQuestion(kind: 'choice' | 'noul' | 'score', index: number): DecisionGraphQuestion {
  const id = `q${index + 1}`;
  if (kind === 'noul') return { id, kind, prompt: 'Is this true?', threshold: 0.8 };
  if (kind === 'score')
    return {
      id,
      kind,
      prompt: 'How strong is this signal?',
      legend: [
        { id: 'low', label: 'Low', value: 0 },
        { id: 'high', label: 'High', value: 1 },
      ],
      ranges: [
        { id: 'low', minimum: 0, maximum: 0.5 },
        { id: 'high', minimum: 0.500001, maximum: 1 },
      ],
    };
  return {
    id,
    kind,
    prompt: 'Which option?',
    options: [{ id: 'option', description: 'Option' }],
    sources: [...DEFAULT_CHOICE_QUESTION_SOURCES],
  };
}

/**
 * Editor for a first-class `decision` node: N typed questions asked in ONE provider
 * call, an optional assembly (tool plans + precedence routes) that combines the answers
 * in code, and the node-level outputs (rendered by the shared AnswerRoutes). Questions
 * MAY select dynamic candidates (`sources`) because the assembly resolves tool/argument
 * choices deterministically — unlike group members. Preview shows everything read-only.
 */
function DecisionBody({
  node,
  preview,
  agentRuntime,
  availableTools,
  onUpdate,
  onResetToDefault,
  planFollowUpOf,
  onPlanFollowUpChange,
}: {
  node: DecisionNode;
  preview: boolean;
  agentRuntime: boolean;
  availableTools?: string[];
  onUpdate: (node: DecisionGraphNode) => void;
  onResetToDefault?: () => void;
  planFollowUpOf?: (planId: string) => PlanFollowUp;
  onPlanFollowUpChange?: (planId: string, mode: PlanFollowUp) => void;
}) {
  const questions = node.questions;
  const choiceQuestions = questions.filter((question) => question.kind === 'choice');
  // Score questions whose ranges (the named output ports of that question) are now
  // authored HERE, in the Assembly, instead of in the question card. The data stays in
  // `questionScore.ranges` (the router routes by `range.id`); only the editing UI moved.
  const scoreQuestions = questions.filter((question) => question.kind === 'score');
  const setQuestions = (next: DecisionGraphQuestion[]) => onUpdate({ ...node, questions: next });
  const updateQuestion = (index: number, next: DecisionGraphQuestion) => setQuestions(questions.map((item, current) => (current === index ? next : item)));
  // Rewrite one score question's ranges by id, preserving question order.
  const setScoreRanges = (questionId: string, ranges: { id: string; minimum: number; maximum: number }[]) =>
    setQuestions(questions.map((item) => (item.id === questionId && item.kind === 'score' ? { ...item, ranges } : item)));
  const assembly = node.assembly ?? {};
  const toolPlans = assembly.toolPlans ?? [];
  const routes = assembly.routes ?? [];
  const setAssembly = (next: DecisionGraphDecisionNode['assembly']) => onUpdate({ ...node, assembly: next });

  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__meta">{uiText('decisionFlow.decisionCallHint')}</p>
        <ul className="lk-decision-card__meta-list">
          {questions.map((question) => (
            <li key={question.id}>
              <code>{question.id}</code> —{' '}
              {uiText('decisionFlow.decisionQuestionLabel', {
                id: question.id,
                kind: question.kind,
              })}
              : {question.prompt}
              {question.kind === 'choice' && question.sources.length
                ? ` · ${uiText('decisionFlow.dynamicOptions')}: ${question.sources.map(label).join(', ')}`
                : ''}
            </li>
          ))}
        </ul>
        {toolPlans.length ? (
          <ul className="lk-decision-card__meta-list">
            {toolPlans.map((plan) => (
              <li key={plan.id}>
                <code>{plan.id}</code> —{' '}
                {plan.toolRef.kind === 'fixed'
                  ? uiText('decisionFlow.decisionPlanFixed', {
                      tool: plan.toolRef.toolId,
                    })
                  : uiText('decisionFlow.decisionPlanFromQuestion', {
                      id: plan.toolRef.questionId,
                    })}
                {' · '}
                {uiText('decisionFlow.decisionPlanArgCount', {
                  count: Object.keys(plan.arguments).length,
                })}
                {plan.when?.length ? ` · ${describeConditions(node, plan.when)}` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        {routes.length ? (
          <ol className="lk-decision-card__meta-list">
            {routes.map((route) => (
              <li key={route.id}>
                <code>{uiText('decisionFlow.routeCode', { id: route.id })}</code> —{' '}
                {uiText('decisionFlow.decisionRouteIf', {
                  conditions: describeConditions(node, route.when),
                })}
              </li>
            ))}
          </ol>
        ) : null}
      </section>
    );
  }

  return (
    <div className="lk-decision-card__body lk-decision-card__decision">
      {agentRuntime ? null : (
        <div className="lk-decision-card__row lk-decision-card__group-fields">
          <label className="lk-decision-card__inline-field">
            {uiText('decisionFlow.order')}
            <input
              aria-label={uiText('decisionFlow.questionOrder')}
              type="number"
              min={0}
              max={1000}
              value={node.order}
              onInput={(event) => onUpdate({ ...node, order: Number(event.currentTarget.value) })}
            />
          </label>
          <label className="lk-decision-card__checkbox">
            <input
              type="checkbox"
              aria-label={uiText('decisionFlow.questionEnabled')}
              checked={node.enabled}
              onChange={(event) => onUpdate({ ...node, enabled: event.target.checked })}
            />
            {uiText('decisionFlow.enabled')}
          </label>
        </div>
      )}

      {agentRuntime ? (
        <div className="lk-decision-card__runtime-sections">
          <RuntimeSectionCard
            title={uiText('decisionFlow.engineHeading')}
            subtitle={uiText('decisionFlow.engineSubtitle')}
            actions={
              onResetToDefault ? (
                <button type="button" className="lk-runtime-section-card__action" onClick={onResetToDefault}>
                  {uiText('decisionFlow.resetEngine')}
                </button>
              ) : null
            }
          >
            <div className="lk-decision-card__engine-stack">
              {questions.map((question, index) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
                  key={`question.${index}`}
                  className="lk-decision-card__question-panel"
                >
                  <SectionDivider
                    label={uiText('decisionFlow.questionPanelTitle', {
                      n: index + 1,
                    })}
                  />
                  <DecisionQuestionRow
                    question={question}
                    index={index}
                    canRemove={questions.length > 1}
                    compactFields
                    availableTools={availableTools}
                    onChange={(next) => {
                      const patched =
                        next.kind === 'score'
                          ? {
                              ...next,
                              ranges: scoreLegendToRanges(next.legend),
                            }
                          : next;
                      updateQuestion(index, patched);
                    }}
                    onRemove={() => setQuestions(questions.filter((_, current) => current !== index))}
                  />
                </div>
              ))}
              {questions.length < 16 ? (
                <button
                  type="button"
                  className="lk-decision-card__add-row"
                  onClick={() => setQuestions([...questions, newDecisionQuestion('choice', questions.length)])}
                >
                  {uiText('decisionFlow.decisionAddQuestion')}
                </button>
              ) : null}
            </div>
          </RuntimeSectionCard>
          <RuntimeSectionCard title={uiText('decisionFlow.decisionAssemblyTitle')} subtitle={uiText('decisionFlow.decisionAssemblyHelp')}>
            <div className="lk-decision-card__runtime-assembly">
              <SectionDivider label={uiText('decisionFlow.runtimeToolExecutionHeading')} />
              <p className="lk-decision-card__group-help">{uiText('decisionFlow.runtimeToolExecutionHelp')}</p>
              {toolPlans.map((plan, index) => (
                <DecisionPlanRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
                  key={`plan.${index}`}
                  node={node}
                  plan={plan}
                  choiceQuestions={choiceQuestions}
                  availableTools={availableTools}
                  compactPlan
                  onChange={(next) =>
                    setAssembly({
                      ...assembly,
                      toolPlans: toolPlans.map((item, current) => (current === index ? next : item)),
                    })
                  }
                  onRemove={() =>
                    setAssembly({
                      ...assembly,
                      toolPlans: toolPlans.filter((_, current) => current !== index),
                    })
                  }
                  followUp={planFollowUpOf?.(plan.id)}
                  onFollowUpChange={onPlanFollowUpChange ? (mode) => onPlanFollowUpChange(plan.id, mode) : undefined}
                />
              ))}
              {toolPlans.length < 1 ? (
                <button
                  type="button"
                  className="lk-decision-card__add-row"
                  onClick={() => {
                    const toolQuestion = questions.find((question) => question.kind === 'choice' && question.sources.includes('authorized_tools'));
                    setAssembly({
                      ...assembly,
                      toolPlans: [
                        {
                          id: 'act',
                          toolRef: { kind: 'fromQuestion', questionId: toolQuestion?.id ?? '' },
                          arguments: {},
                          autoArguments: true,
                        },
                      ],
                    });
                  }}
                >
                  {uiText('decisionFlow.runtimeAddToolExecution')}
                </button>
              ) : null}
            </div>
          </RuntimeSectionCard>
        </div>
      ) : (
        <fieldset className="lk-decision-card__group lk-decision-card__decision-questions">
          <legend>{uiText('decisionFlow.decisionQuestionsHeading')}</legend>
          {questions.map((question, index) => (
            <DecisionQuestionRow
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
              key={`question.${index}`}
              question={question}
              index={index}
              canRemove={questions.length > 1}
              availableTools={availableTools}
              onChange={(next) => updateQuestion(index, next)}
              onRemove={() => setQuestions(questions.filter((_, current) => current !== index))}
            />
          ))}
          {questions.length < 16 ? (
            <button
              type="button"
              className="lk-decision-card__add-row"
              onClick={() => setQuestions([...questions, newDecisionQuestion('choice', questions.length)])}
            >
              {uiText('decisionFlow.decisionAddQuestion')}
            </button>
          ) : null}
        </fieldset>
      )}

      {!agentRuntime ? (
        <fieldset className="lk-decision-card__group lk-decision-card__decision-assembly">
          <legend>{uiText('decisionFlow.decisionAssemblyHeading')}</legend>
          <p className="lk-decision-card__catalogs-help">{uiText('decisionFlow.decisionAssemblyHelp')}</p>

          {scoreQuestions.length ? (
            <div className="lk-decision-card__decision-scoreports">
              <h5>{uiText('decisionFlow.decisionScorePortsHeading')}</h5>
              <p className="lk-decision-card__group-help">{uiText('decisionFlow.decisionScorePortsHelp')}</p>
              {scoreQuestions.map((question) =>
                question.kind === 'score' ? (
                  <div key={`scoreports.${question.id}`} className="lk-decision-card__decision-scoreport">
                    <div className="lk-decision-card__decision-block-head">
                      <div className="lk-decision-card__decision-block-heading">
                        <span className="lk-decision-card__decision-block-eyebrow">{uiText('decisionFlow.decisionScorePortsBlockType')}</span>
                        <span className="lk-decision-card__decision-block-title">
                          {uiText('decisionFlow.decisionScorePortsBlockTitle', {
                            id: question.id,
                          })}
                        </span>
                        <span className="lk-decision-card__decision-block-desc">{question.prompt}</span>
                      </div>
                    </div>
                    <ScoreRangesEditor ranges={question.ranges} onChange={(ranges) => setScoreRanges(question.id, ranges)} />
                  </div>
                ) : null,
              )}
            </div>
          ) : null}

          <div className="lk-decision-card__decision-plans">
            <h5>{uiText('decisionFlow.decisionPlansHeading')}</h5>
            {toolPlans.map((plan, index) => (
              <DecisionPlanRow
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
                key={`plan.${index}`}
                node={node}
                plan={plan}
                choiceQuestions={choiceQuestions}
                availableTools={availableTools}
                onChange={(next) =>
                  setAssembly({
                    ...assembly,
                    toolPlans: toolPlans.map((item, current) => (current === index ? next : item)),
                  })
                }
                onRemove={() =>
                  setAssembly({
                    ...assembly,
                    toolPlans: toolPlans.filter((_, current) => current !== index),
                  })
                }
              />
            ))}
            {toolPlans.length < 16 ? (
              <button
                type="button"
                className="lk-decision-card__add-row"
                onClick={() =>
                  setAssembly({
                    ...assembly,
                    toolPlans: [
                      ...toolPlans,
                      {
                        id: `plan${toolPlans.length + 1}`,
                        toolRef: { kind: 'fixed', toolId: 'tool.id' },
                        arguments: {},
                      },
                    ],
                  })
                }
              >
                {uiText('decisionFlow.decisionAddPlan')}
              </button>
            ) : null}
          </div>

          <div className="lk-decision-card__decision-routes">
            <h5>{uiText('decisionFlow.decisionRoutesHeading')}</h5>
            <p className="lk-decision-card__group-help">{uiText('decisionFlow.decisionRoutesHelp')}</p>
            <ol className="lk-decision-card__decision-route-list">
              {routes.map((route, index) => (
                <DecisionRouteRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited.
                  key={`route.${index}`}
                  node={node}
                  route={route}
                  index={index}
                  onChange={(next) =>
                    setAssembly({
                      ...assembly,
                      routes: routes.map((item, current) => (current === index ? next : item)),
                    })
                  }
                  onRemove={() =>
                    setAssembly({
                      ...assembly,
                      routes: routes.filter((_, current) => current !== index),
                    })
                  }
                />
              ))}
            </ol>
            {routes.length < 32 ? (
              <button
                type="button"
                className="lk-decision-card__add-row"
                onClick={() =>
                  setAssembly({
                    ...assembly,
                    routes: [
                      ...routes,
                      {
                        id: `route${routes.length + 1}`,
                        when: [defaultCondition(questions)],
                        to: `route${routes.length + 1}`,
                      },
                    ],
                  })
                }
              >
                {uiText('decisionFlow.decisionAddRoute')}
              </button>
            ) : null}
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}

/** One editable decision question: id + type + prompt + per-type fields (with sources for choice). */
function DecisionQuestionRow({
  question,
  index,
  canRemove,
  compactFields,
  availableTools,
  onChange,
  onRemove,
}: {
  question: DecisionGraphQuestion;
  index: number;
  canRemove: boolean;
  compactFields?: boolean;
  availableTools?: string[];
  onChange: (next: DecisionGraphQuestion) => void;
  onRemove?: () => void;
}) {
  return (
    <div className="lk-decision-card__decision-question">
      <div className="lk-decision-card__decision-question-head">
        <div className="lk-decision-card__row lk-decision-card__decision-question-fields">
          <label className="lk-decision-card__field-inline">
            <span className="lk-decision-card__field-name">{uiText('decisionFlow.decisionQuestionId')}</span>
            {compactFields ? null : <span className="lk-decision-card__field-desc">{uiText('decisionFlow.decisionQuestionIdDesc')}</span>}
            <input
              aria-label={uiText('decisionFlow.decisionQuestionId')}
              value={question.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) => onChange({ ...question, id: event.currentTarget.value.trim() })}
            />
          </label>
          <label className="lk-decision-card__field-inline">
            <span className="lk-decision-card__field-name">{uiText('decisionFlow.decisionQuestionKind')}</span>
            {compactFields ? null : <span className="lk-decision-card__field-desc">{uiText('decisionFlow.decisionQuestionKindDesc')}</span>}
            <select
              aria-label={uiText('decisionFlow.decisionQuestionKind')}
              value={question.kind}
              onChange={(event) => onChange(newDecisionQuestion(event.currentTarget.value as 'choice' | 'noul' | 'score', index))}
            >
              <option value="choice">{KIND_BADGE.choice}</option>
            </select>
          </label>
        </div>
        {canRemove ? (
          <button
            type="button"
            className="lk-decision-card__row-trash"
            aria-label={uiText('decisionFlow.decisionRemoveQuestion', {
              id: question.id,
            })}
            title={uiText('decisionFlow.decisionRemoveQuestion', {
              id: question.id,
            })}
            onClick={onRemove}
          >
            <Icon name="Trash" size="sm" />
          </button>
        ) : null}
      </div>
      <label className="lk-decision-card__field">
        <span className="lk-decision-card__field-name">{uiText('decisionFlow.decisionQuestionPrompt')}</span>
        {compactFields ? null : <span className="lk-decision-card__field-desc">{uiText('decisionFlow.decisionQuestionPromptDesc')}</span>}
        <textarea
          aria-label={uiText('decisionFlow.decisionQuestionPrompt')}
          value={question.prompt}
          rows={2}
          onInput={(event) => onChange({ ...question, prompt: event.currentTarget.value })}
        />
      </label>
      {question.kind === 'noul' ? (
        <label className="lk-decision-card__inline-field">
          {uiText('decisionFlow.trueThreshold')}
          <input
            aria-label={uiText('decisionFlow.trueThreshold')}
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={question.threshold}
            onInput={(event) =>
              onChange({
                ...question,
                threshold: Number(event.currentTarget.value),
              })
            }
          />
        </label>
      ) : null}
      {question.kind === 'choice' ? (
        <div className="lk-decision-card__sub-panel" data-subkind="choice">
          {compactFields ? <SectionDivider label={uiText('decisionFlow.choiceOptions')} /> : null}
          <fieldset className="lk-decision-card__group">
            {compactFields ? null : <legend>{uiText('decisionFlow.choiceOptions')}</legend>}
            <ChoiceOptionsEditor options={question.options} onChange={(options) => onChange({ ...question, options })} />
            <DynamicCatalogsEditor
              sources={question.sources}
              onChangeSources={(sources) => onChange({ ...question, sources })}
              availableTools={availableTools}
              compact={compactFields}
              nestedInChoice={compactFields}
              sourceAriaLabel={(source) =>
                uiText('decisionFlow.decisionQuestionSource', {
                  id: question.id,
                  kind: source,
                })
              }
            />
          </fieldset>
        </div>
      ) : null}
      {question.kind === 'score' ? (
        <div className="lk-decision-card__sub-panel" data-subkind="score">
          {compactFields ? <SectionDivider label={uiText('decisionFlow.scoreConfig')} /> : null}
          <fieldset className="lk-decision-card__group">
            {compactFields ? null : <legend>{uiText('decisionFlow.scoreConfig')}</legend>}
            <div className="lk-decision-card__score-section">
              <h5>{uiText('decisionFlow.scoreLegend')}</h5>
              {compactFields ? null : <p className="lk-decision-card__group-help">{uiText('decisionFlow.scoreLegendHint')}</p>}
              <ScoreLegendEditor legend={question.legend} onChange={(legend) => onChange({ ...question, legend })} />
            </div>
            {compactFields ? null : <p className="lk-decision-card__group-help">{uiText('decisionFlow.scoreRangesMovedHint')}</p>}
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}

/** One tool plan: id + tool source (fixed / from a choice question) + per-arg sources + gates. */
function DecisionPlanRow({
  node,
  plan,
  choiceQuestions,
  availableTools,
  compactPlan,
  onChange,
  onRemove,
  followUp,
  onFollowUpChange,
}: {
  node: DecisionNode;
  plan: DecisionGraphToolPlan;
  choiceQuestions: DecisionGraphQuestion[];
  availableTools?: string[];
  compactPlan?: boolean;
  onChange: (next: DecisionGraphToolPlan) => void;
  onRemove?: () => void;
  followUp?: PlanFollowUp;
  onFollowUpChange?: (mode: PlanFollowUp) => void;
}) {
  const listId = useId();
  const argEntries = Object.entries(plan.arguments);
  const when = plan.when ?? [];
  // Fix 1 (BUG 400) — a `fromQuestion` toolRef may ONLY point at a choice question that
  // offers the `authorized_tools` catalog (the schema rejects anything else with
  // "toolRef question must offer authorized_tools"). Restrict the picker to those, disable
  // the option when none exist, and pick the FIRST valid one when switching kinds.
  const toolChoiceQuestions = choiceQuestions.filter((question) => question.kind === 'choice' && question.sources.includes('authorized_tools'));
  const canUseFromQuestion = toolChoiceQuestions.length > 0;
  const setArg = (name: string, source: DecisionGraphArgSource) => onChange({ ...plan, arguments: { ...plan.arguments, [name]: source } });
  const renameArg = (from: string, to: string) => {
    const next: Record<string, DecisionGraphArgSource> = {};
    for (const [key, value] of Object.entries(plan.arguments)) next[key === from ? to : key] = value;
    onChange({ ...plan, arguments: next });
  };
  const removeArg = (name: string) => {
    const next = { ...plan.arguments };
    delete next[name];
    onChange({ ...plan, arguments: next });
  };
  if (compactPlan)
    return (
      <div className="lk-decision-card__decision-plan">
        <p>{uiText('runtime.actionSurface.materializedArguments')}</p>
        <label>
          {uiText('decisionFlow.decisionToolFromQuestion')}
          <select
            aria-label={uiText('decisionFlow.decisionPlanQuestion', { id: plan.id })}
            value={plan.toolRef.kind === 'fromQuestion' ? plan.toolRef.questionId : ''}
            onChange={(event) =>
              onChange({ ...plan, toolRef: { kind: 'fromQuestion', questionId: event.currentTarget.value }, arguments: {}, autoArguments: true })
            }
          >
            {toolChoiceQuestions.map((question) => (
              <option key={question.id} value={question.id}>
                {question.id}
              </option>
            ))}
          </select>
        </label>
        {followUp && onFollowUpChange ? (
          <label>
            {uiText('decisionFlow.planFollowUp')}
            <select
              aria-label={uiText('decisionFlow.planFollowUp')}
              value={followUp}
              onChange={(event) => onFollowUpChange(event.currentTarget.value as PlanFollowUp)}
            >
              <option value="loop">{uiText('decisionFlow.planFollowUpLoop')}</option>
              <option value="deliver">{uiText('decisionFlow.planFollowUpDeliver')}</option>
            </select>
          </label>
        ) : null}
      </div>
    );
  return (
    <div className="lk-decision-card__decision-plan" data-compact-plan={compactPlan || undefined}>
      {compactPlan ? null : (
        <div className="lk-decision-card__decision-block-head">
          <div className="lk-decision-card__decision-block-heading">
            <span className="lk-decision-card__decision-block-eyebrow">{uiText('decisionFlow.decisionPlanBlockTitle')}</span>
            <span className="lk-decision-card__decision-block-title">{uiText('decisionFlow.decisionPlanBlockName', { id: plan.id })}</span>
            <span className="lk-decision-card__decision-block-desc">{uiText('decisionFlow.decisionPlanBlockDesc')}</span>
          </div>
          <button
            type="button"
            className="lk-decision-card__row-trash"
            aria-label={uiText('decisionFlow.decisionRemovePlan', {
              id: plan.id,
            })}
            title={uiText('decisionFlow.decisionRemovePlan', { id: plan.id })}
            onClick={onRemove}
          >
            <Icon name="Trash" size="sm" />
          </button>
        </div>
      )}
      <div className="lk-decision-card__decision-block-fields">
        {compactPlan ? null : (
          <label className="lk-decision-card__field">
            {uiText('decisionFlow.decisionPlanId')}
            <input
              aria-label={uiText('decisionFlow.decisionPlanId')}
              value={plan.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) => onChange({ ...plan, id: event.currentTarget.value.trim() })}
            />
          </label>
        )}
        <label className="lk-decision-card__field">
          {uiText('decisionFlow.decisionPlanToolSource')}
          <select
            aria-label={uiText('decisionFlow.decisionPlanToolSource')}
            value={plan.toolRef.kind}
            onChange={(event) =>
              onChange({
                ...plan,
                toolRef:
                  event.currentTarget.value === 'fromQuestion'
                    ? {
                        kind: 'fromQuestion',
                        questionId: toolChoiceQuestions[0]?.id ?? '',
                      }
                    : { kind: 'fixed', toolId: 'tool.id' },
              })
            }
          >
            <option value="fixed">{uiText('decisionFlow.decisionToolFixed')}</option>
            <option value="fromQuestion" disabled={!canUseFromQuestion}>
              {uiText('decisionFlow.decisionToolFromQuestion')}
            </option>
          </select>
          {!canUseFromQuestion ? <span className="lk-decision-card__field-desc">{uiText('decisionFlow.decisionToolFromQuestionDisabled')}</span> : null}
        </label>
      </div>
      {plan.toolRef.kind === 'fixed' ? (
        <div className="lk-decision-card__field">
          {uiText('decisionFlow.toolId')}
          {compactPlan && availableTools?.length ? (
            <select
              aria-label={uiText('decisionFlow.decisionPlanFixedTool', {
                id: plan.id,
              })}
              value={plan.toolRef.toolId}
              onChange={(event) =>
                onChange({
                  ...plan,
                  toolRef: {
                    kind: 'fixed',
                    toolId: event.currentTarget.value,
                  },
                })
              }
            >
              <option value="">{uiText('decisionFlow.decisionPickTool')}</option>
              {availableTools.map((tool) => (
                <option key={tool} value={tool}>
                  {tool}
                </option>
              ))}
            </select>
          ) : (
            <>
              <input
                aria-label={uiText('decisionFlow.decisionPlanFixedTool', {
                  id: plan.id,
                })}
                list={listId}
                value={plan.toolRef.toolId}
                onInput={(event) =>
                  onChange({
                    ...plan,
                    toolRef: {
                      kind: 'fixed',
                      toolId: event.currentTarget.value,
                    },
                  })
                }
              />
              <datalist id={listId}>
                {availableTools?.map((tool) => (
                  <option key={tool} value={tool} />
                ))}
              </datalist>
            </>
          )}
        </div>
      ) : (
        <label className="lk-decision-card__field">
          {uiText('decisionFlow.decisionToolFromQuestion')}
          <select
            aria-label={uiText('decisionFlow.decisionPlanQuestion', {
              id: plan.id,
            })}
            value={plan.toolRef.questionId}
            onChange={(event) =>
              onChange({
                ...plan,
                toolRef: {
                  kind: 'fromQuestion',
                  questionId: event.currentTarget.value,
                },
              })
            }
          >
            <option value="">{uiText('decisionFlow.decisionPickQuestion')}</option>
            {toolChoiceQuestions.map((question) => (
              <option key={question.id} value={question.id}>
                {question.id}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="lk-decision-card__decision-args">
        <label className="lk-decision-card__checkbox">
          <input
            type="checkbox"
            aria-label={uiText('decisionFlow.decisionAutoArguments')}
            checked={plan.autoArguments ?? false}
            onChange={(event) =>
              onChange({
                ...plan,
                autoArguments: event.currentTarget.checked || undefined,
              })
            }
          />
          {uiText('decisionFlow.decisionAutoArguments')}
        </label>
        <span className="lk-decision-card__group-help">
          {plan.autoArguments ? uiText('decisionFlow.decisionAutoArgumentsHelp') : uiText('decisionFlow.decisionArgsHelp')}
        </span>
        {argEntries.length ? (
          <div className="lk-decision-card__col-headers lk-decision-card__col-headers--arg" aria-hidden="true">
            <span>{uiText('decisionFlow.colArgName')}</span>
            <span>{uiText('decisionFlow.colArgSource')}</span>
            <span>{uiText('decisionFlow.colArgValue')}</span>
            <span className="lk-decision-card__col-headers-spacer" />
          </div>
        ) : null}
        {argEntries.map(([name, source], argIndex) => (
          <div
            className="lk-decision-card__decision-arg"
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while arg names are being edited.
            key={`arg.${argIndex}`}
          >
            <input
              aria-label={uiText('decisionFlow.decisionArgName', {
                plan: plan.id,
              })}
              value={name}
              placeholder={uiText('decisionFlow.decisionArgNamePlaceholder')}
              onInput={(event) => renameArg(name, event.currentTarget.value.trim())}
            />
            <select
              aria-label={uiText('decisionFlow.decisionArgSource', { name })}
              value={source.kind}
              onChange={(event) => setArg(name, newArgSource(event.currentTarget.value as DecisionGraphArgSource['kind'], node.questions))}
            >
              {ARG_SOURCE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {argSourceLabel(kind)}
                </option>
              ))}
            </select>
            {source.kind === 'fixed' ? (
              <input
                aria-label={uiText('decisionFlow.decisionArgFixedValue', {
                  name,
                })}
                value={typeof source.value === 'string' ? source.value : source.value === undefined ? '' : JSON.stringify(source.value)}
                onInput={(event) =>
                  setArg(name, {
                    kind: 'fixed',
                    value: event.currentTarget.value,
                  })
                }
              />
            ) : null}
            {source.kind === 'fromQuestionChoice' ? (
              <select
                aria-label={uiText('decisionFlow.decisionArgQuestion', {
                  name,
                })}
                value={source.questionId}
                onChange={(event) =>
                  setArg(name, {
                    kind: 'fromQuestionChoice',
                    questionId: event.currentTarget.value,
                  })
                }
              >
                <option value="">{uiText('decisionFlow.decisionPickQuestion')}</option>
                {node.questions
                  .filter((question) => question.kind === 'choice')
                  .map((question) => (
                    <option key={question.id} value={question.id}>
                      {question.id}
                    </option>
                  ))}
              </select>
            ) : null}
            {source.kind === 'fromQuestionScore' ? (
              <select
                aria-label={uiText('decisionFlow.decisionArgQuestion', {
                  name,
                })}
                value={source.questionId}
                onChange={(event) =>
                  setArg(name, {
                    kind: 'fromQuestionScore',
                    questionId: event.currentTarget.value,
                  })
                }
              >
                <option value="">{uiText('decisionFlow.decisionPickQuestion')}</option>
                {node.questions
                  .filter((question) => question.kind === 'score')
                  .map((question) => (
                    <option key={question.id} value={question.id}>
                      {question.id}
                    </option>
                  ))}
              </select>
            ) : null}
            <button
              type="button"
              className="lk-decision-card__row-trash"
              aria-label={uiText('decisionFlow.decisionRemoveArg', { name })}
              onClick={() => removeArg(name)}
            >
              <Icon name="Trash" size="sm" />
            </button>
          </div>
        ))}
        <button type="button" className="lk-decision-card__add-row" onClick={() => setArg(`arg${argEntries.length + 1}`, { kind: 'fixed', value: '' })}>
          {uiText('decisionFlow.decisionAddArg')}
        </button>
      </div>

      <ConditionList
        node={node}
        conditions={when}
        heading={compactPlan ? uiText('decisionFlow.runtimeToolWhenHeading') : uiText('decisionFlow.decisionGateHeading')}
        emptyHint={uiText('decisionFlow.decisionGateEmpty')}
        runtimeConditions={compactPlan}
        onChange={(next) => onChange({ ...plan, when: next.length ? next : undefined })}
      />
      {followUp && onFollowUpChange ? (
        <label className="lk-decision-card__field">
          {uiText('decisionFlow.planFollowUp')}
          <select
            aria-label={uiText('decisionFlow.planFollowUp')}
            value={followUp}
            onChange={(event) => onFollowUpChange(event.currentTarget.value as PlanFollowUp)}
          >
            <option value="deliver">{uiText('decisionFlow.planFollowUpDeliver')}</option>
            <option value="loop">{uiText('decisionFlow.planFollowUpLoop')}</option>
          </select>
          <span className="lk-decision-card__field-desc">{uiText('decisionFlow.planFollowUpHelp')}</span>
        </label>
      ) : null}
    </div>
  );
}

/** One precedence route: id + ordered conditions ("IF … THEN go to route:<id>"). */
function DecisionRouteRow({
  node,
  route,
  index,
  onChange,
  onRemove,
}: {
  node: DecisionNode;
  route: DecisionGraphRoute;
  index: number;
  onChange: (next: DecisionGraphRoute) => void;
  onRemove?: () => void;
}) {
  return (
    <li className="lk-decision-card__decision-route">
      <div className="lk-decision-card__decision-block-head">
        <div className="lk-decision-card__decision-block-heading">
          <div className="lk-decision-card__decision-route-head-info">
            <span className="lk-decision-card__decision-precedence">{uiText('decisionFlow.decisionPrecedence', { n: index + 1 })}</span>
            <span className="lk-decision-card__decision-block-eyebrow">{uiText('decisionFlow.decisionRouteBlockType')}</span>
            <code className="lk-decision-card__id">{uiText('decisionFlow.routeCode', { id: route.id })}</code>
          </div>
          <span className="lk-decision-card__decision-block-desc">{uiText('decisionFlow.decisionRouteBlockDesc')}</span>
        </div>
        <button
          type="button"
          className="lk-decision-card__row-trash"
          aria-label={uiText('decisionFlow.decisionRemoveRoute', {
            id: route.id,
          })}
          title={uiText('decisionFlow.decisionRemoveRoute', { id: route.id })}
          onClick={onRemove}
        >
          <Icon name="Trash" size="sm" />
        </button>
      </div>
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.decisionRouteId')}
        <input
          aria-label={uiText('decisionFlow.decisionRouteId')}
          value={route.id}
          placeholder={uiText('decisionFlow.placeholderId')}
          onInput={(event) =>
            onChange({
              ...route,
              id: event.currentTarget.value.trim(),
              to: event.currentTarget.value.trim(),
            })
          }
        />
      </label>
      <ConditionList
        node={node}
        conditions={route.when}
        heading={uiText('decisionFlow.decisionRouteWhenHeading')}
        emptyHint={uiText('decisionFlow.decisionRouteWhenEmpty')}
        onChange={(next) => onChange({ ...route, when: next.length ? next : route.when })}
      />
    </li>
  );
}

function ScoreLevelConditionValue({
  node,
  condition,
  onChange,
}: {
  node: DecisionNode;
  condition: Extract<DecisionGraphCondition, { kind: 'scoreAtLeast' }>;
  onChange: (level: number) => void;
}) {
  const scoreQuestion = node.questions.find(
    (item): item is Extract<DecisionGraphQuestion, { kind: 'score' }> => item.id === condition.questionId && item.kind === 'score',
  );
  return (
    <select
      aria-label={uiText('decisionFlow.decisionCondLevel')}
      value={String(condition.level)}
      onChange={(event) => onChange(Number(event.currentTarget.value))}
    >
      <option value="">{uiText('decisionFlow.decisionPickScoreLevel')}</option>
      {scoreQuestion?.legend.map((level) => (
        <option key={level.id} value={String(level.value)}>
          {level.label || level.id} ({level.value})
        </option>
      ))}
    </select>
  );
}

/** Shared editor for a list of typed conditions (used by both plan gates and routes). */
function ConditionList({
  node,
  conditions,
  heading,
  emptyHint,
  runtimeConditions,
  onChange,
}: {
  node: DecisionNode;
  conditions: DecisionGraphCondition[];
  heading: string;
  emptyHint: string;
  runtimeConditions?: boolean;
  onChange: (next: DecisionGraphCondition[]) => void;
}) {
  const updateCondition = (index: number, next: DecisionGraphCondition) => onChange(conditions.map((item, current) => (current === index ? next : item)));
  const choiceOptions = (questionId: string) => {
    const question = node.questions.find((item) => item.id === questionId);
    return question?.kind === 'choice' ? question.options : [];
  };
  return (
    <div className="lk-decision-card__decision-conditions">
      <span className="lk-decision-card__group-help">{heading}</span>
      {conditions.length === 0 ? (
        <p className="lk-decision-card__meta">{emptyHint}</p>
      ) : (
        <div className="lk-decision-card__col-headers lk-decision-card__col-headers--condition" aria-hidden="true">
          <span>{uiText('decisionFlow.colCondType')}</span>
          <span>{uiText('decisionFlow.colCondQuestion')}</span>
          <span>{uiText('decisionFlow.colCondLimit')}</span>
          <span className="lk-decision-card__col-headers-spacer" />
        </div>
      )}
      {conditions.map((condition, index) => (
        <div
          className="lk-decision-card__decision-condition"
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while values are being edited.
          key={`cond.${index}`}
        >
          <select
            aria-label={uiText('decisionFlow.decisionCondKind')}
            value={condition.kind}
            onChange={(event) => updateCondition(index, newCondition(event.currentTarget.value as DecisionGraphCondition['kind'], node.questions))}
          >
            {CONDITION_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {conditionKindLabel(kind)}
              </option>
            ))}
          </select>
          <select
            aria-label={uiText('decisionFlow.decisionCondQuestion')}
            value={condition.questionId}
            onChange={(event) =>
              updateCondition(index, {
                ...condition,
                questionId: event.currentTarget.value,
              })
            }
          >
            <option value="">{uiText('decisionFlow.decisionPickQuestion')}</option>
            {node.questions.map((question) => (
              <option key={question.id} value={question.id}>
                {question.id}
              </option>
            ))}
          </select>
          {condition.kind === 'noulAtLeast' || condition.kind === 'confidenceAtLeast' ? (
            <input
              aria-label={uiText('decisionFlow.decisionCondThreshold')}
              type="number"
              min={0}
              max={1}
              step={0.01}
              value={condition.threshold}
              onInput={(event) =>
                updateCondition(index, {
                  ...condition,
                  threshold: Number(event.currentTarget.value),
                })
              }
            />
          ) : null}
          {condition.kind === 'scoreAtLeast' ? (
            runtimeConditions ? (
              <ScoreLevelConditionValue node={node} condition={condition} onChange={(level) => updateCondition(index, { ...condition, level })} />
            ) : (
              <input
                aria-label={uiText('decisionFlow.decisionCondLevel')}
                type="number"
                step={0.01}
                value={condition.level}
                onInput={(event) =>
                  updateCondition(index, {
                    ...condition,
                    level: Number(event.currentTarget.value),
                  })
                }
              />
            )
          ) : null}
          {condition.kind === 'choiceIs' ? (
            <select
              aria-label={uiText('decisionFlow.decisionCondOption')}
              value={condition.optionId}
              onChange={(event) =>
                updateCondition(index, {
                  ...condition,
                  optionId: event.currentTarget.value,
                })
              }
            >
              <option value="">{uiText('decisionFlow.decisionPickOption')}</option>
              {choiceOptions(condition.questionId).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.id}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            className="lk-decision-card__row-trash"
            aria-label={uiText('decisionFlow.decisionRemoveCondition')}
            onClick={() => onChange(conditions.filter((_, current) => current !== index))}
          >
            <Icon name="Trash" size="sm" />
          </button>
        </div>
      ))}
      <button type="button" className="lk-decision-card__add-row" onClick={() => onChange([...conditions, defaultCondition(node.questions)])}>
        {uiText('decisionFlow.decisionAddCondition')}
      </button>
    </div>
  );
}

function TerminalBody({
  node,
  preview,
  onUpdate,
}: {
  node: Extract<DecisionGraphNode, { kind: 'terminal' }>;
  preview: boolean;
  onUpdate: (node: DecisionGraphNode) => void;
}) {
  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__meta">
          {uiText('decisionFlow.result')}: {node.result === 'completed' ? uiText('decisionFlow.completed') : uiText('decisionFlow.blocked')}
          {node.reason ? ` · ${node.reason}` : ''}
        </p>
      </section>
    );
  }
  return (
    <div className="lk-decision-card__body">
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.result')}
        <select
          aria-label={uiText('decisionFlow.terminalResult')}
          value={node.result}
          onChange={(event) =>
            onUpdate({
              ...node,
              result: event.currentTarget.value as 'completed' | 'blocked',
            })
          }
        >
          <option value="completed">{uiText('decisionFlow.completed')}</option>
          <option value="blocked">{uiText('decisionFlow.blocked')}</option>
        </select>
      </label>
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.reason')}
        <textarea
          aria-label={uiText('decisionFlow.terminalReason')}
          value={node.reason ?? ''}
          rows={2}
          onInput={(event) => onUpdate({ ...node, reason: event.currentTarget.value })}
        />
      </label>
    </div>
  );
}
