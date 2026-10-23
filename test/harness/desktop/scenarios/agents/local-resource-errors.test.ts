import { expect, test } from 'bun:test';
import { findLocalResourceError } from '@/server/lilka/messages/domain/services/local-resource-error';
import { StreamCapacityError } from '@/server/lilka/messages/domain/services/stream-resource-budget';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';

test('capacity classifiers preserve bounded causes and prohibit provider fallback without blocking ordinary validation', () => {
  const original = new StreamCapacityError('Stream retained-byte budget exceeded: fixture');
  const wrapped = new Error('tool failed', { cause: original });
  expect(findLocalResourceError(wrapped)).toBe(original);
  expect(findLocalResourceError({ error: 'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED' })).toBeInstanceOf(Error);
  const cycle: { cause?: unknown; message: string } = { message: 'ordinary validation' };
  cycle.cause = cycle;
  expect(findLocalResourceError(cycle)).toBeUndefined();
  const usecase = GenerateConversationStreamUseCase.prototype as unknown as { isRetryableError(error: unknown, backend: 'model' | 'acp'): boolean };
  const adapter = AiAdapter.prototype as unknown as { canTryNextModel(error: unknown, index: number, count: number): boolean };
  for (const error of [original, wrapped, new Error('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED'), new Error('SUBAGENT_DIALOGUE_CONTEXT_BUDGET_EXCEEDED')]) {
    expect(usecase.isRetryableError(error, 'model')).toBe(false);
    expect(adapter.canTryNextModel(error, 0, 2)).toBe(false);
  }
  expect(usecase.isRetryableError(new Error('tool validation requires another field'), 'model')).toBe(true);
  expect(adapter.canTryNextModel(new Error('provider temporarily unavailable'), 0, 2)).toBe(true);
});
