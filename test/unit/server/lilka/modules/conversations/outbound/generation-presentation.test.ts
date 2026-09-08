import { expect, it } from 'bun:test';
import { ConversationMessageSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

it('preserves actual message lifecycle and timing in the public conversation contract, including partial failures and legacy absence', () => {
  const base = { id: '11111111-1111-4111-8111-111111111111', role: 'assistant', content: 'Partial answer', createdAt: new Date() };
  const failed = ConversationMessageSchema.parse({
    ...base,
    lifecycleStatus: 'failed',
    generationStartedAt: new Date('2026-09-05T00:00:00Z'),
    failedAt: new Date('2026-09-05T00:00:08Z'),
    completedAt: null,
  });
  expect(failed.lifecycleStatus).toBe('failed');
  expect(failed.content).toBe('Partial answer');
  expect(failed.completedAt).toBeNull();
  expect(failed.failedAt?.getTime()).toBe(Date.parse('2026-09-05T00:00:08Z'));
  expect(ConversationMessageSchema.parse(base).lifecycleStatus).toBeUndefined();
  expect(ConversationMessageSchema.parse({ ...base, lifecycleStatus: 'cancelled' }).lifecycleStatus).toBe('cancelled');
});
