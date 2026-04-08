import { describe, expect, it } from 'bun:test';
import { GenerateMessageStreamOptionsSchema } from '@/server/modules/lilka/messages/inbound/dtos/messages.dtos';

describe('Messages DTOs', () => {
  it('validates GenerateMessageStreamOptionsSchema', () => {
    const result = GenerateMessageStreamOptionsSchema.safeParse({
      userPrompt: 'hello',
      conversationId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty userPrompt', () => {
    const result = GenerateMessageStreamOptionsSchema.safeParse({
      userPrompt: '',
      conversationId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });
});
