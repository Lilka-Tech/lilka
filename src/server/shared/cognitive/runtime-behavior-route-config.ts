import {
  COGNITIVE_FALLBACK_TRIGGERS,
  type CognitiveFallbackTrigger,
  type CognitiveOperation,
  type CognitiveRoute,
  CognitiveRouteSchema,
} from '@/server/shared/types/cognitive-policy';
import type { CognitiveEngineRef } from '@/server/shared/types/cognitive-policy';

export type RuntimeBehaviorRouteConfig = {
  fallbackOn: CognitiveRoute['fallbackOn'];
  escalateTo?: CognitiveRoute['escalateTo'];
  timeoutMs: number;
  maxRetries: number;
  onUnsupported: CognitiveRoute['onUnsupported'];
};

const escalationOperations = new Set<CognitiveOperation>(['memory_selection', 'knowledge_selection', 'context_selection']);

export function parseRuntimeBehaviorRouteConfig(
  prompts: Record<string, string>,
  defaults: Partial<RuntimeBehaviorRouteConfig> = {},
): RuntimeBehaviorRouteConfig {
  const fallbackRaw = (prompts.fallbackOn ?? 'error,timeout,low_confidence,invalid_decision')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const fallbackOn = fallbackRaw.filter((item): item is CognitiveFallbackTrigger =>
    (COGNITIVE_FALLBACK_TRIGGERS as readonly string[]).includes(item),
  );
  const escalateRaw = prompts.escalateTo?.trim();
  const escalateTo =
    escalateRaw === 'reasoning' || escalateRaw === 'generation' || escalateRaw === 'coding' ? escalateRaw : undefined;
  return {
    fallbackOn: fallbackOn.length ? fallbackOn : (defaults.fallbackOn ?? ['error', 'timeout']),
    escalateTo: defaults.escalateTo ?? escalateTo,
    timeoutMs: Number.parseInt(prompts.timeoutMs ?? String(defaults.timeoutMs ?? 30_000), 10) || 30_000,
    maxRetries: Number.parseInt(prompts.maxRetries ?? String(defaults.maxRetries ?? 0), 10) || 0,
    onUnsupported: prompts.onUnsupported === 'skip' ? 'skip' : (defaults.onUnsupported ?? 'error'),
  };
}

export function buildModelRoute(
  engine: CognitiveEngineRef,
  operation: CognitiveOperation,
  config: RuntimeBehaviorRouteConfig,
): CognitiveRoute {
  const escalateTo = escalationOperations.has(operation) ? undefined : config.escalateTo;
  return CognitiveRouteSchema.parse({
    engines: [engine],
    fallbackOn: config.fallbackOn,
    onUnsupported: config.onUnsupported,
    escalateTo,
    timeoutMs: config.timeoutMs,
    maxRetries: config.maxRetries,
  });
}
