import {
  COGNITIVE_OPERATION_REQUIREMENTS,
  type CognitiveCapability,
  type CognitiveEngineRef,
  type CognitiveOperation,
  type CognitivePolicy,
} from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';

export type CognitiveEngineDescriptor = {
  ref: CognitiveEngineRef;
  name: string;
  capabilities: CognitiveCapability[];
  unavailableReason?: string;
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
export function modelCognitiveCapabilities(model: Pick<ModelEntity, 'supportsTools' | 'inputModalities'>): CognitiveCapability[] {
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
  if (engine.capabilities.includes('external_loop') && !['loop', 'reasoning', 'generation', 'coding'].includes(operation)) return false;
  if (operation === 'loop') {
    return controller === 'closed'
      ? engine.capabilities.includes('selection') && !engine.capabilities.includes('external_loop')
      : engine.capabilities.includes('generation');
  }
  return COGNITIVE_OPERATION_REQUIREMENTS[operation].some((capability) => engine.capabilities.includes(capability));
}
