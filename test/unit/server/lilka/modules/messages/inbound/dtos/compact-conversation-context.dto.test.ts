import { describe, expect, it } from 'bun:test';
import { CompactConversationContextInputSchema } from '@/server/lilka/messages/inbound/dtos/message.dto';

const conversationId = '00000000-0000-4000-8000-000000000000';

describe('CompactConversationContextInputSchema', () => {
  it('accepts a conversationId without a focus instruction', () => {
    const result = CompactConversationContextInputSchema.safeParse({ conversationId });
    expect(result.success).toBe(true);
    expect(result.data?.focusInstruction).toBeUndefined();
  });

  it('accepts and trims a focus instruction', () => {
    const result = CompactConversationContextInputSchema.safeParse({ conversationId, focusInstruction: '  Foque nos testes de smoke  ' });
    expect(result.success).toBe(true);
    expect(result.data?.focusInstruction).toBe('Foque nos testes de smoke');
  });

  it('rejects a focus instruction longer than 500 characters', () => {
    const result = CompactConversationContextInputSchema.safeParse({ conversationId, focusInstruction: 'a'.repeat(501) });
    expect(result.success).toBe(false);
  });
});
