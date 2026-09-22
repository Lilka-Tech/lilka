import {
  COGNITIVE_OPERATION_REQUIREMENTS,
  COGNITIVE_OPERATIONS,
  type CognitiveCapability,
  type CognitiveEngineRef,
  type CognitiveOperation,
  type CognitivePolicy,
} from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { languageModelProviderUnavailableReason } from '@/server/shared/modules/ai/model-provider-capabilities';

export type CognitiveEngineDescriptor = {
  ref: CognitiveEngineRef;
  name: string;
  capabilities: CognitiveCapability[];
  unavailableReason?: string;
  questionKinds?: Array<'choice' | 'score' | 'noul'>;
  decisionContract?: {
    protocolVersion: string;
    questionKinds: Array<'choice' | 'score' | 'noul'>;
    maxBatchSize: number;
    contextLimit: { status: 'known'; tokens: number } | { status: 'unknown'; tokens: null };
    confidence: { supported: boolean; semantics: string };
    availability: 'available' | 'unavailable';
  };
};

export type CognitivePolicyDiagnostic = {
  operation: CognitiveOperation;
  engine?: CognitiveEngineRef;
  code:
    | 'COGNITIVE_ENGINE_NOT_FOUND'
    | 'COGNITIVE_ENGINE_DENIED'
    | 'COGNITIVE_ENGINE_UNAVAILABLE'
    | 'COGNITIVE_CAPABILITY_UNSUPPORTED'
    | 'COGNITIVE_CONFIDENCE_UNSUPPORTED'
    | 'COGNITIVE_OPERATION_UNSUPPORTED';
  message: string;
};

/** Structured output is validated by Lilka's model decision adapter, not a native provider guarantee. */
export function modelCognitiveCapabilities(
  model: Pick<ModelEntity, 'supportsTools' | 'inputModalities'> & Partial<Pick<ModelEntity, 'provider'>>,
): CognitiveCapability[] {
  if (languageModelProviderUnavailableReason(model.provider?.name)) return [];
  return [
    'generation',
    'reasoning',
    'coding',
    'selection',
    'ranking',
    'structured_output',
    ...(model.inputModalities?.includes('image') ? ['vision' as const] : []),
    ...(model.supportsTools ? ['tool_calling' as const] : []),
  ];
}

export function decisionCognitiveCapabilities(support: { confidence: boolean; speculativeFanOut: boolean }): CognitiveCapability[] {
  return [
    'selection',
    'structured_output',
    ...(support.confidence ? ['confidence' as const] : []),
    ...(support.speculativeFanOut ? ['speculative_fan_out' as const] : []),
  ];
}

export function acpCognitiveCapabilities(): CognitiveCapability[] {
  return ['generation', 'reasoning', 'coding', 'external_loop'];
}

export function supportsCognitiveOperation(
  engine: CognitiveEngineDescriptor,
  operation: CognitiveOperation,
  controller: CognitivePolicy['controller'],
): boolean {
  // ACP describes what its own controller can do; this integration cannot invoke
  // its internal reasoning/generation/coding as independent runtime operations.
  if (engine.capabilities.includes('external_loop')) return operation === 'loop' && controller === 'generative';
  if (operation === 'loop') {
    return controller === 'closed'
      ? engine.capabilities.includes('selection') && !engine.capabilities.includes('external_loop')
      : engine.capabilities.includes('generation');
  }
  return COGNITIVE_OPERATION_REQUIREMENTS[operation].some((capability) => engine.capabilities.includes(capability));
}

/** External controllers cannot invoke Lilka's internal action selectors or delegated helpers. */
export function externalLoopIncompatibleOperations(policy: CognitivePolicy): CognitiveOperation[] {
  if (!policy.routes.loop?.engines.some((engine) => engine.kind === 'acp')) return [];
  const supported = new Set<CognitiveOperation>(['loop', 'memory_selection', 'knowledge_selection', 'context_selection']);
  return COGNITIVE_OPERATIONS.filter((operation) => !supported.has(operation) && Boolean(policy.routes[operation]?.engines.length));
}
