import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import {
  CognitiveEngineRefSchema,
  type CognitiveOperation,
  type CognitivePolicy,
  CognitivePolicySchema,
  type CognitiveRoute,
  CognitiveRouteSchema,
} from '../types/cognitive-policy.types';
import type { DecisionDomain, DecisionPolicy } from '../types/decision.types';
import { DEFAULT_DECISION_TIMEOUT_MS } from './decision-deadline';
import { resolveExecutionStrategy } from './execution-strategy';

type EngineRef = CognitiveRoute['engines'][number];

// biome-ignore-start lint/style/useNamingConvention: Existing decision domain keys are persisted snake_case identifiers.
export const DECISION_OPERATION: Record<DecisionDomain, CognitiveOperation> = {
  tool_routing: 'tool_selection',
  tool_args_closed: 'tool_arguments',
  subagent_routing: 'subagent_selection',
  memory_routing: 'memory_selection',
  knowledge_gate: 'knowledge_selection',
  workflow_transition: 'workflow_transition',
};
// biome-ignore-end lint/style/useNamingConvention: Existing decision domain keys are persisted snake_case identifiers.

export interface CognitivePolicyAgentConfig {
  cognitivePolicy?: CognitivePolicy | null;
  executionStrategy?: ExecutionStrategy | null;
  decisionModelId?: string | null;
  decisionMode?: DecisionMode | null;
  decisionPolicy?: DecisionPolicy | null;
  model?: { id: string } | null;
  fallbackModelIds?: string[];
  acpProvider?: { id: string } | null;
  fallbackAcpProviderIds?: string[];
  executionSequence?: Array<{ type: 'model' | 'acp'; id: string }>;
}

export interface ResolvedCognitivePolicy {
  source: 'legacy' | 'explicit';
  policy: CognitivePolicy;
  decisionMode: DecisionMode;
  diagnostics: string[];
}

export interface CognitivePresetEngines {
  generationEngines: EngineRef[];
  decisionEngine?: EngineRef;
  /** Omitted only by legacy readers that predate the capability catalog. */
  decisionSupportsConfidence?: boolean;
  decisionPolicy?: DecisionPolicy | null;
}

const decisionFallbacks: CognitiveRoute['fallbackOn'] = ['error', 'timeout', 'low_confidence', 'invalid_decision', 'stale', 'unsupported'];

/** Expands a preset once. The saved routes, not this label, control later execution. */
export function createCognitivePreset(preset: ExecutionStrategy, engines: CognitivePresetEngines): CognitivePolicy {
  const closed = preset === ExecutionStrategy.SYSTEM_1_FIRST || preset === ExecutionStrategy.SYSTEM_1_ONLY;
  const generation = preset !== ExecutionStrategy.SYSTEM_1_ONLY;
  const decisions = preset !== ExecutionStrategy.SYSTEM_2_ONLY;
  const routes: CognitivePolicy['routes'] = {};
  const generationRoute = (modelOnly = false) =>
    CognitiveRouteSchema.parse({
      engines: engines.generationEngines.filter((engine) => !modelOnly || engine.kind === 'model'),
      fallbackOn: ['error', 'timeout'],
      timeoutMs: 120_000,
    });
  const decisionRoute = (domain?: DecisionDomain): CognitiveRoute =>
    CognitiveRouteSchema.parse({
      engines: engines.decisionEngine ? [engines.decisionEngine] : [],
      fallbackOn: generation ? decisionFallbacks : [],
      onUnsupported: generation ? 'skip' : 'error',
      // Model selection runs a full structured inference request; retain fast adapter defaults for decision backends.
      timeoutMs: engines.decisionPolicy?.inlineTimeoutMs ?? (engines.decisionEngine?.kind === 'model' ? 30_000 : DEFAULT_DECISION_TIMEOUT_MS),
      maxRetries: engines.decisionPolicy?.maxStaleRetries ?? 1,
      minConfidence:
        engines.decisionSupportsConfidence === false
          ? undefined
          : ((domain ? engines.decisionPolicy?.thresholds?.[domain] : undefined) ?? engines.decisionPolicy?.thresholds?.default ?? 0.7),
      preferSpeculativeFanOut: engines.decisionPolicy?.preferSpeculativeFanOut !== false,
    });
  routes.loop = closed ? decisionRoute('tool_routing') : generationRoute();
  // Every possible loop engine must be able to call the installed helpers.
  // A closed controller can still escalate to model helpers when an unused ACP is present in legacy configuration.
  if (generation && (closed || !engines.generationEngines.some((engine) => engine.kind === 'acp'))) {
    for (const operation of ['reasoning', 'generation', 'coding'] as const) {
      const route = generationRoute(true);
      if (route.engines.length) routes[operation] = route;
    }
    const memoryWrite = generationRoute(true);
    if (memoryWrite.engines.length) routes.memory_write = memoryWrite;
  }
  if (decisions) {
    for (const [domain, operation] of Object.entries(DECISION_OPERATION) as Array<[DecisionDomain, CognitiveOperation]>) {
      const enabled = engines.decisionPolicy?.enabledDomains;
      if (enabled?.length && !enabled.includes(domain)) continue;
      routes[operation] = decisionRoute(domain);
    }
  }
  if (preset === ExecutionStrategy.SYSTEM_1_FIRST && routes.generation?.engines.length) {
    for (const operation of ['loop', 'tool_selection', 'tool_arguments'] as const) {
      const route = routes[operation];
      if (route)
        routes[operation] = {
          ...route,
          onUnsupported: 'error',
          escalateTo: 'generation',
        };
    }
  }
  return CognitivePolicySchema.parse({
    version: 1,
    preset,
    controller: closed ? 'closed' : 'generative',
    routes,
  });
}

function legacyGenerationEngines(agent: CognitivePolicyAgentConfig): EngineRef[] {
  if (agent.executionSequence?.length) return agent.executionSequence.map(({ type, id }) => CognitiveEngineRefSchema.parse({ kind: type, id }));
  if (agent.acpProvider) {
    return [agent.acpProvider.id, ...(agent.fallbackAcpProviderIds ?? [])].map((id) => CognitiveEngineRefSchema.parse({ kind: 'acp', id }));
  }
  return agent.model ? [agent.model.id, ...(agent.fallbackModelIds ?? [])].map((id) => CognitiveEngineRefSchema.parse({ kind: 'model', id })) : [];
}

/** Legacy inspection does not persist a migration or change the existing execution path. */
export function resolveCognitivePolicy(agent: CognitivePolicyAgentConfig): ResolvedCognitivePolicy {
  if (agent.cognitivePolicy != null) {
    return {
      source: 'explicit',
      policy: CognitivePolicySchema.parse(
        Object.fromEntries(
          Object.entries(agent.cognitivePolicy).filter(
            ([key]) => !['provenance', 'confirmationRequirements', 'compatibilityDiagnostics', 'effectivePolicyHash'].includes(key),
          ),
        ),
      ),
      decisionMode: agent.cognitivePolicy.decisionParticipation === 'shadow' ? DecisionMode.SHADOW : DecisionMode.AUTHORITY,
      diagnostics: [],
    };
  }
  const strategy = resolveExecutionStrategy(agent);
  const decisionMode = agent.decisionMode ?? DecisionMode.NONE;
  const policy = createCognitivePreset(strategy, {
    generationEngines: legacyGenerationEngines(agent),
    decisionEngine: agent.decisionModelId
      ? CognitiveEngineRefSchema.parse({
          kind: 'decision',
          id: agent.decisionModelId,
        })
      : undefined,
    decisionPolicy: agent.decisionPolicy,
  });
  const diagnostics: string[] = [];
  if (strategy === ExecutionStrategy.SYSTEM_1_ONLY && (!agent.decisionModelId || decisionMode !== DecisionMode.AUTHORITY)) {
    diagnostics.push('Closed control requires a configured decision engine with authority.');
  }
  return { source: 'legacy', policy, decisionMode, diagnostics };
}

export function resolveCognitiveRoute(resolved: ResolvedCognitivePolicy, operation: CognitiveOperation): CognitiveRoute | undefined {
  return resolved.policy.routes[operation];
}
