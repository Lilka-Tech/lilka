import type { CognitiveFallbackTrigger, CognitivePolicy } from '../types/cognitive-policy.types';

export function cognitiveFallbackTrigger(error: unknown): CognitiveFallbackTrigger {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const name = error instanceof Error ? error.name : '';
  return code === 'COGNITIVE_OPERATION_UNSUPPORTED'
    ? 'unsupported'
    : name === 'TimeoutError' || code === 'stream_idle_timeout' || code === 'cognitive_engine_timeout'
      ? 'timeout'
      : 'error';
}

/** Published reasoning and delegated work also commit an attempt, even without final text. */
export function hasPublishedCognitiveOutput(text: string, parts: readonly { type: string }[]): boolean {
  return (
    Boolean(text.trim()) ||
    parts.some(
      (part) =>
        ['text-delta', 'reasoning-delta', 'tool-call', 'tool-result', 'tool-error'].includes(part.type) ||
        part.type.startsWith('subagent-') ||
        part.type.startsWith('advisor-'),
    )
  );
}

/** Legacy recovery stays unchanged; explicit routes cannot borrow its implicit fallback rules. */
export function canFallbackCognitiveLoop(policy: CognitivePolicy | null | undefined, error: unknown, hasPublishedOutput: boolean): boolean {
  if (!policy) return true;
  if (hasPublishedOutput) return false;
  if (error && typeof error === 'object' && 'cognitiveLoopCommitted' in error && error.cognitiveLoopCommitted === true) return false;
  const trigger = cognitiveFallbackTrigger(error);
  return policy.routes.loop?.fallbackOn.includes(trigger) === true;
}
