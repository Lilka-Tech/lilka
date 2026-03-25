import { describe, expect, it } from 'bun:test';
import { CreateConversationSchema } from '@/server/modules/conversations/inbound/dtos/conversations.dtos';

describe('Conversations DTOs', () => {
  it('validates CreateConversationSchema', () => {
    const result = CreateConversationSchema.safeParse({});
    expect(result.success).toBe(true);
  });
});
