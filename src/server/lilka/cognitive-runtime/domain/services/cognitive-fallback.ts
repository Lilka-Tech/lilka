import type { CognitivePolicy } from '../types/cognitive-policy.types';

/** Legacy recovery stays unchanged; explicit routes cannot borrow its implicit fallback rules. */
export function canFallbackCognitiveLoop(policy: CognitivePolicy | null | undefined, error: unknown, hasPublishedOutput: boolean): boolean {
  if (!policy) return true;
  if (hasPublishedOutput) return false;
  if (error && typeof error === 'object' && 'cognitiveLoopCommitted' in error && error.cognitiveLoopCommitted === true) return false;
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const name = error instanceof Error ? error.name : '';
  const trigger = code === 'COGNITIVE_OPERATION_UNSUPPORTED' ? 'unsupported' : name === 'TimeoutError' || code === 'stream_idle_timeout' ? 'timeout' : 'error';
  return policy.routes.loop?.fallbackOn.includes(trigger) === true;
}
