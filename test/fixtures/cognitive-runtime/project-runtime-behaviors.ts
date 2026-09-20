import type { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import type { CognitivePolicy, CognitiveRoute } from '@/server/shared/types/cognitive-policy';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { UUID } from '@/server/shared/types/uuid';

type EngineIds = { modelId: string; decisionId: string };

async function upsert(
  service: SystemBehaviorService,
  projectId: UUID,
  behaviorKey: string,
  input: { enabled: boolean; prompts?: Record<string, string> },
) {
  await service.update({
    projectId,
    behaviorKey: behaviorKey as never,
    enabled: input.enabled,
    prompts: input.prompts ?? {},
    replacePrompts: true,
  });
}

function routePrompts(route: CognitiveRoute | undefined, extra: Record<string, string> = {}): Record<string, string> {
  if (!route) return extra;
  return {
    ...extra,
    fallbackOn: route.fallbackOn.join(','),
    timeoutMs: String(route.timeoutMs ?? 30_000),
    maxRetries: String(route.maxRetries ?? 0),
    onUnsupported: route.onUnsupported ?? 'error',
    ...(route.escalateTo ? { escalateTo: route.escalateTo } : {}),
    ...(route.minConfidence != null ? { minConfidence: String(route.minConfidence) } : {}),
  };
}

function engineRefs(engines: CognitiveRoute['engines']): string {
  return engines.map((engine) => `${engine.kind}:${engine.id}`).join(',');
}

function executorPrompts(route: CognitiveRoute | undefined): Record<string, string> {
  const engine = route?.engines[0];
  if (!engine) return {};
  if (engine.kind === 'decision') return { executorKind: 'decision', decisionModelId: engine.id, ...routePrompts(route) };
  if (engine.kind === 'acp') return { executorKind: 'acp', agentId: engine.id, ...routePrompts(route) };
  return { executorKind: 'model', modelId: engine.id, ...routePrompts(route) };
}

/** Applies an explicit cognitive policy onto project runtime behaviors (test + migration helpers). */
export async function applyCognitivePolicyToProjectBehaviors(
  service: SystemBehaviorService,
  projectId: UUID,
  policy: CognitivePolicy,
): Promise<void> {
  const loop = policy.routes.loop;
  const loopEngine = loop?.engines[0];
  const loopExtras = loop && loop.engines.length > 1 ? engineRefs(loop.engines.slice(1)) : '';

  if (loopEngine?.kind === 'decision') {
    const controllerPrompts = {
      controllerMode: 'closed',
      decisionModelId: loopEngine.id,
      closedEscalationMode: loop?.escalateTo === 'generation' ? 'generation' : 'none',
      ...(loopExtras ? { engineRefs: loopExtras } : {}),
      ...routePrompts(loop, { decisionModelId: loopEngine.id }),
    };
    delete controllerPrompts.escalateTo;
    await upsert(service, projectId, 'agent-controller', {
      enabled: true,
      prompts: controllerPrompts,
    });
  } else if (loopEngine) {
    await upsert(service, projectId, 'agent-controller', {
      enabled: true,
      prompts: {
        controllerMode: 'generative',
        executorKind: loopEngine.kind === 'acp' ? 'acp' : 'model',
        ...(loopEngine.kind === 'acp' ? { agentId: loopEngine.id } : { modelId: loopEngine.id }),
        ...(loopExtras ? { engineRefs: loopExtras } : {}),
        ...routePrompts(loop),
      },
    });
  } else {
    await upsert(service, projectId, 'agent-controller', { enabled: false, prompts: {} });
  }

  const aux = (key: string, operation: keyof CognitivePolicy['routes']) =>
    upsert(service, projectId, key, {
      enabled: Boolean(policy.routes[operation]?.engines.length),
      prompts: executorPrompts(policy.routes[operation]),
    });

  await aux('generation-auxiliary', 'generation');
  await aux('reasoning-auxiliary', 'reasoning');
  await aux('coding-auxiliary', 'coding');
  await aux('memory-write-tool', 'memory_write');

  await upsert(service, projectId, 'tool-routing', {
    enabled: Boolean(policy.routes.tool_selection?.engines.length && policy.routes.tool_arguments?.engines.length),
    prompts: executorPrompts(policy.routes.tool_selection),
  });

  await upsert(service, projectId, 'subagent-delegation', {
    enabled: Boolean(policy.routes.subagent_selection?.engines.length),
    prompts: {
      ...executorPrompts(policy.routes.subagent_selection),
      maxCalls: String(policy.children.maxCalls ?? 3),
      maxConcurrent: String(policy.children.maxConcurrent ?? 3),
      maxDepth: String(policy.children.maxDepth ?? 3),
    },
  });

  await upsert(service, projectId, 'workflow-transition', {
    enabled: Boolean(policy.routes.workflow_transition?.engines.length),
    prompts: executorPrompts(policy.routes.workflow_transition),
  });

  await upsert(service, projectId, 'memory-context', {
    enabled: policy.memory.retrieval,
    prompts: {
      ...executorPrompts(policy.routes.memory_selection),
      retrieval: policy.memory.retrieval ? 'true' : 'false',
      scopes: policy.memory.scopes.join(',') || 'user,project',
      maxResults: String(policy.memory.maxResults ?? 6),
      selectionFallback: policy.memory.selectionFallback,
      writeMode: policy.memory.writeMode === 'disabled' ? 'disabled' : 'tools',
    },
  });

  await upsert(service, projectId, 'knowledge-context', {
    enabled: policy.knowledge.retrieval,
    prompts: {
      ...executorPrompts(policy.routes.knowledge_selection),
      retrieval: policy.knowledge.retrieval ? 'true' : 'false',
      selectionFallback: policy.knowledge.selectionFallback,
    },
  });

  await upsert(service, projectId, 'context-filter', {
    enabled: Boolean(policy.routes.context_selection?.engines.length),
    prompts: executorPrompts(policy.routes.context_selection),
  });
}

/** Mirrors legacy presets using Harness runtime behaviors (v0). */
export async function configureProjectRuntimeStrategy(
  service: SystemBehaviorService,
  projectId: UUID,
  strategy: ExecutionStrategy,
  engines: EngineIds,
): Promise<void> {
  const { createCognitivePreset } = await import('@/server/lilka/cognitive-runtime/domain/services/cognitive-policy');
  const policy = createCognitivePreset(strategy, {
    generationEngines: [{ kind: 'model', id: engines.modelId }],
    decisionEngine: { kind: 'decision', id: engines.decisionId },
  });
  await applyCognitivePolicyToProjectBehaviors(service, projectId, policy);
}
