import { resolveDecisionModelIdAlias } from '@/server/shared/cognitive/decision-model-id-alias';
import { createProjectRuntimeBasePolicy } from '@/server/shared/cognitive/project-runtime-base-policy';
import { buildModelRoute, parseRuntimeBehaviorRouteConfig } from '@/server/shared/cognitive/runtime-behavior-route-config';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { parseToolFilterFromPrompts } from '@/server/shared/helpers/cognitive-tool-filter.helper';
import {
  CognitiveEngineRefSchema,
  type CognitiveOperation,
  type CognitivePolicy,
  CognitivePolicySchema,
  CognitiveRouteSchema,
} from '@/server/shared/types/cognitive-policy';
import {
  RUNTIME_CONTEXT_BEHAVIOR_KEYS,
  type RuntimeContextBehaviorKey,
  type RuntimeContextBehaviorSnapshot,
} from '@/server/shared/types/runtime-context-behavior';

const projectManagedOperations = [
  'reasoning',
  'generation',
  'coding',
  'tool_selection',
  'tool_arguments',
  'memory_selection',
  'memory_write',
  'knowledge_selection',
  'context_selection',
  'subagent_selection',
  'workflow_transition',
] as const satisfies readonly CognitiveOperation[];

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function parseIntPrompt(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? String(fallback), 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseScopes(value: string | undefined): MemoryScopeType[] {
  const raw = (value ?? 'user,project')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const scopes: MemoryScopeType[] = [];
  if (raw.includes('user')) scopes.push(MemoryScopeType.USER);
  if (raw.includes('project')) scopes.push(MemoryScopeType.PROJECT);
  return scopes.length ? scopes : [MemoryScopeType.USER, MemoryScopeType.PROJECT];
}

function parseSelectionFallback(value: string | undefined): CognitivePolicy['memory']['selectionFallback'] {
  if (value === 'skip' || value === 'error' || value === 'retrieval_order') return value;
  return 'retrieval_order';
}

function routeFromPrompts(
  operation: CognitiveOperation,
  prompts: Record<string, string>,
  defaultTimeoutMs: number,
  options?: { jevDecisionModelId?: string | null },
) {
  const config = parseRuntimeBehaviorRouteConfig(prompts, { timeoutMs: defaultTimeoutMs });
  const decisionModelId = resolveDecisionModelIdAlias(prompts.decisionModelId, options?.jevDecisionModelId ?? null);
  if (decisionModelId && (prompts.executorKind === 'decision' || operation === 'workflow_transition')) {
    return buildModelRoute(CognitiveEngineRefSchema.parse({ kind: 'decision', id: decisionModelId }), operation, config);
  }
  const id = prompts.modelId?.trim();
  if (!id) return undefined;
  return buildModelRoute(CognitiveEngineRefSchema.parse({ kind: 'model', id }), operation, config);
}

function applyOptionalRoute(
  policy: CognitivePolicy,
  operation: CognitiveOperation,
  snapshot: RuntimeContextBehaviorSnapshot | undefined,
  defaultTimeoutMs = 30_000,
  options?: { jevDecisionModelId?: string | null },
) {
  if (!snapshot?.enabled) {
    delete policy.routes[operation];
    return;
  }
  const route = routeFromPrompts(operation, snapshot.prompts, defaultTimeoutMs, options);
  if (route) policy.routes[operation] = route;
  else delete policy.routes[operation];
}

function parseDeniedRefs(raw: string | undefined) {
  return (raw ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((entry) => {
      const [kind, id] = entry.split(':');
      if ((kind !== 'model' && kind !== 'decision' && kind !== 'acp') || !id?.trim()) return null;
      return CognitiveEngineRefSchema.parse({ kind, id: id.trim() });
    })
    .filter((ref): ref is NonNullable<typeof ref> => ref != null);
}

function applyEngineDenylist(policy: CognitivePolicy, snapshot: RuntimeContextBehaviorSnapshot | undefined): void {
  if (!snapshot?.enabled) return;
  policy.deniedEngines = parseDeniedRefs(snapshot.prompts.deniedRefs);
}

type ProjectRuntimePolicyOptions = { jevDecisionModelId?: string | null };

function applyMemoryContext(policy: CognitivePolicy, snapshot: RuntimeContextBehaviorSnapshot | undefined, options?: ProjectRuntimePolicyOptions): void {
  if (!snapshot?.enabled) {
    policy.memory = { ...policy.memory, retrieval: false };
    delete policy.routes.memory_selection;
    return;
  }
  const { prompts } = snapshot;
  policy.memory = {
    retrieval: parseBoolean(prompts.retrieval, true),
    scopes: parseScopes(prompts.scopes),
    maxResults: Number.parseInt(prompts.maxResults ?? '6', 10) || 6,
    selectionFallback: parseSelectionFallback(prompts.selectionFallback),
    writeMode: prompts.writeMode === 'disabled' ? 'disabled' : 'tools',
  };
  const route = routeFromPrompts('memory_selection', prompts, 30_000, options);
  if (route) policy.routes.memory_selection = route;
  else delete policy.routes.memory_selection;
}

function applyKnowledgeContext(policy: CognitivePolicy, snapshot: RuntimeContextBehaviorSnapshot | undefined, options?: ProjectRuntimePolicyOptions): void {
  if (!snapshot?.enabled) {
    policy.knowledge = { ...policy.knowledge, retrieval: false };
    delete policy.routes.knowledge_selection;
    return;
  }
  const { prompts } = snapshot;
  policy.knowledge = {
    retrieval: parseBoolean(prompts.retrieval, true),
    selectionFallback: parseSelectionFallback(prompts.selectionFallback),
  };
  const route = routeFromPrompts('knowledge_selection', prompts, 30_000, options);
  if (route) policy.routes.knowledge_selection = route;
  else delete policy.routes.knowledge_selection;
}

function applyContextFilter(policy: CognitivePolicy, snapshot: RuntimeContextBehaviorSnapshot | undefined, options?: ProjectRuntimePolicyOptions): void {
  if (!snapshot?.enabled) {
    delete policy.routes.context_selection;
    return;
  }
  const route = routeFromPrompts('context_selection', snapshot.prompts, 30_000, options);
  if (route) policy.routes.context_selection = route;
  else delete policy.routes.context_selection;
}

function parseEngineRefList(
  raw: string | undefined,
  primary?: ReturnType<typeof CognitiveEngineRefSchema.parse>,
): ReturnType<typeof CognitiveEngineRefSchema.parse>[] {
  const parsed = parseDeniedRefs(raw);
  if (parsed.length) return parsed;
  return primary ? [primary] : [];
}

function applyAgentController(policy: CognitivePolicy, snapshot: RuntimeContextBehaviorSnapshot | undefined, options?: ProjectRuntimePolicyOptions): void {
  if (!snapshot?.enabled) return;
  const { prompts } = snapshot;
  const closed = prompts.controllerMode === 'closed';
  const closedDecisionId = resolveDecisionModelIdAlias(prompts.decisionModelId, options?.jevDecisionModelId ?? null);
  const primary = closed
    ? closedDecisionId
      ? CognitiveEngineRefSchema.parse({ kind: 'decision', id: closedDecisionId })
      : undefined
    : prompts.executorKind === 'acp' && prompts.agentId?.trim()
      ? CognitiveEngineRefSchema.parse({ kind: 'acp', id: prompts.agentId.trim() })
      : prompts.modelId?.trim()
        ? CognitiveEngineRefSchema.parse({ kind: 'model', id: prompts.modelId.trim() })
        : undefined;
  const engines = parseEngineRefList(prompts.engineRefs, primary);
  if (!engines.length) return;
  policy.controller = closed ? 'closed' : 'generative';
  policy.preset = undefined;
  const config = parseRuntimeBehaviorRouteConfig(prompts, {
    timeoutMs: engines[0]?.kind === 'model' ? 120_000 : 30_000,
    fallbackOn: closed ? ['error', 'timeout', 'low_confidence', 'invalid_decision', 'stale', 'unsupported'] : ['error', 'timeout'],
  });
  const loopEscalationPending = closed && prompts.closedEscalationMode === 'generation';
  policy.routes.loop = CognitiveRouteSchema.parse({
    engines,
    fallbackOn: config.fallbackOn,
    onUnsupported: config.onUnsupported,
    escalateTo: loopEscalationPending ? undefined : config.escalateTo,
    timeoutMs: config.timeoutMs,
    maxRetries: config.maxRetries,
    minConfidence: prompts.minConfidence ? Number.parseFloat(prompts.minConfidence) : undefined,
  });
}

function applyToolRouting(
  policy: CognitivePolicy,
  snapshot: RuntimeContextBehaviorSnapshot | undefined,
  options?: { jevDecisionModelId?: string | null },
): void {
  if (!snapshot?.enabled) {
    for (const operation of ['tool_selection', 'tool_arguments'] as const) delete policy.routes[operation];
    return;
  }
  const selection = routeFromPrompts('tool_selection', snapshot.prompts, 30_000, options);
  const argumentsRoute = routeFromPrompts('tool_arguments', snapshot.prompts, 30_000, options);
  if (!selection || !argumentsRoute) {
    for (const operation of ['tool_selection', 'tool_arguments'] as const) delete policy.routes[operation];
    return;
  }
  policy.routes.tool_selection = selection;
  policy.routes.tool_arguments = argumentsRoute;
  policy.toolFilter = parseToolFilterFromPrompts(snapshot.prompts);
}

function applySubagentDelegation(policy: CognitivePolicy, snapshot: RuntimeContextBehaviorSnapshot | undefined, options?: ProjectRuntimePolicyOptions): void {
  if (!snapshot?.enabled) {
    delete policy.routes.subagent_selection;
    return;
  }
  const { prompts } = snapshot;
  policy.children = {
    ...policy.children,
    maxCalls: parseIntPrompt(prompts.maxCalls, 3, 0, 100),
    maxConcurrent: parseIntPrompt(prompts.maxConcurrent, 3, 1, 16),
    maxDepth: parseIntPrompt(prompts.maxDepth, 3, 1, 16),
  };
  const route = routeFromPrompts('subagent_selection', prompts, 30_000, options);
  if (route) policy.routes.subagent_selection = route;
  else delete policy.routes.subagent_selection;
}

function applyWorkflowTransition(policy: CognitivePolicy, snapshot: RuntimeContextBehaviorSnapshot | undefined, options?: ProjectRuntimePolicyOptions): void {
  if (!snapshot?.enabled) {
    delete policy.routes.workflow_transition;
    return;
  }
  const route = routeFromPrompts('workflow_transition', snapshot.prompts, 30_000, options);
  if (route) policy.routes.workflow_transition = route;
  else delete policy.routes.workflow_transition;
}

function stripProjectManagedRoutes(policy: CognitivePolicy): void {
  for (const operation of projectManagedOperations) delete policy.routes[operation];
}

function applyClosedLoopEscalation(policy: CognitivePolicy, snapshots: Partial<Record<RuntimeContextBehaviorKey, RuntimeContextBehaviorSnapshot>>): void {
  const controller = snapshots['agent-controller'];
  if (!controller?.enabled || controller.prompts.controllerMode !== 'closed') return;
  if (controller.prompts.closedEscalationMode !== 'generation') return;
  if (!snapshots['generation-auxiliary']?.enabled || !snapshots['generation-auxiliary'].prompts.modelId?.trim()) return;
  if (!policy.routes.generation?.engines.length) return;
  for (const operation of ['loop', 'tool_selection', 'tool_arguments'] as const) {
    const route = policy.routes[operation];
    if (!route) continue;
    policy.routes[operation] = { ...route, onUnsupported: 'error', escalateTo: 'generation' };
  }
}

/** Project-owned runtime behaviors are the only composition source in v0. */
export function applyProjectRuntimeContextPolicy(
  _agent: object = {},
  snapshots: Partial<Record<RuntimeContextBehaviorKey, RuntimeContextBehaviorSnapshot>>,
  engineDenylist?: RuntimeContextBehaviorSnapshot,
  options?: ProjectRuntimePolicyOptions,
): CognitivePolicy {
  const policy = CognitivePolicySchema.parse(structuredClone(createProjectRuntimeBasePolicy()));
  stripProjectManagedRoutes(policy);
  applyAgentController(policy, snapshots['agent-controller'], options);
  applyMemoryContext(policy, snapshots['memory-context'], options);
  applyKnowledgeContext(policy, snapshots['knowledge-context'], options);
  applyContextFilter(policy, snapshots['context-filter'], options);
  applyToolRouting(policy, snapshots['tool-routing'], options);
  applyOptionalRoute(policy, 'reasoning', snapshots['reasoning-auxiliary'], 120_000, options);
  applyOptionalRoute(policy, 'generation', snapshots['generation-auxiliary'], 120_000, options);
  applyOptionalRoute(policy, 'coding', snapshots['coding-auxiliary'], 120_000, options);
  applyOptionalRoute(policy, 'memory_write', snapshots['memory-write-tool'], 120_000, options);
  applySubagentDelegation(policy, snapshots['subagent-delegation'], options);
  applyWorkflowTransition(policy, snapshots['workflow-transition'], options);
  applyClosedLoopEscalation(policy, snapshots);
  applyEngineDenylist(policy, engineDenylist);
  return CognitivePolicySchema.parse(policy);
}

export function runtimeContextBehaviorKeys(): readonly RuntimeContextBehaviorKey[] {
  return RUNTIME_CONTEXT_BEHAVIOR_KEYS;
}
