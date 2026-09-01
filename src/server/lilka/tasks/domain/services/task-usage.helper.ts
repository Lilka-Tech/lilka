import type { DomainLanguageModelUsage } from '@/server/shared/types/message-generation.type';

export type RunUsageAccumulator = {
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  costStatus?: 'local' | 'calculated' | 'unavailable';
};

/**
 * Accumulates a step's reported usage into the task-level totals. Providers are
 * inconsistent: some emit `inputTokens`/`outputTokens`, some `promptTokens`/
 * `completionTokens`, and some only a single `totalTokens`. The total-only case
 * is attributed to output so completed runs surface real metrics instead of "—".
 */
export function accumulateStepUsage(streamUsage: DomainLanguageModelUsage | undefined, usage: RunUsageAccumulator): void {
  if (!streamUsage) return;
  const input = streamUsage.inputTokens ?? streamUsage.promptTokens ?? 0;
  const output = streamUsage.outputTokens ?? streamUsage.completionTokens ?? 0;
  usage.tokensIn += input;
  usage.tokensOut += output;
  if (input === 0 && output === 0 && (streamUsage.totalTokens ?? 0) > 0) {
    usage.tokensOut += streamUsage.totalTokens as number;
  }
  const costStatus = streamUsage.costStatus ?? (streamUsage.costUsd != null ? 'calculated' : undefined);
  if (costStatus === 'unavailable') {
    usage.costStatus = 'unavailable';
    usage.costUsd = null;
  } else if (usage.costStatus !== 'unavailable' && costStatus === 'calculated') {
    usage.costStatus = 'calculated';
    usage.costUsd = (usage.costUsd ?? 0) + (streamUsage.costUsd ?? 0);
  } else if (!usage.costStatus && costStatus === 'local') {
    usage.costStatus = 'local';
    usage.costUsd = 0;
  }
}
