import { expect, test } from 'bun:test';
import { CognitiveContextSelectionService } from '@/server/lilka/messages/outbound/adapters/cognitive-context-selection.service';

test('preserves the authorized memory and knowledge contexts without a topology-specific selector', async () => {
  const memoryContext = { warnings: ['degraded'] } as never;
  const knowledge = { context: 'authorized context', citations: [] };
  const result = await new CognitiveContextSelectionService().select({
    agent: { id: 'agent' } as never,
    memoryContext,
    knowledge,
    query: 'question',
  });
  expect(result.memoryContext).toBe(memoryContext);
  expect(result.knowledge).toBe(knowledge);
});

test('preserves the caller cancellation reason before exposing context', async () => {
  const reason = new DOMException('cancelled', 'AbortError');
  await expect(
    new CognitiveContextSelectionService().select({
      agent: { id: 'agent' } as never,
      memoryContext: {},
      knowledge: { context: '', citations: [] },
      query: 'question',
      abortSignal: AbortSignal.abort(reason),
    }),
  ).rejects.toBe(reason);
});
