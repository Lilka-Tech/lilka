import { describe, expect, it } from 'bun:test';
import { ConversationStreamInputSchema } from '@/server/lilka/messages/inbound/dtos/message.dto';

describe('Messages DTOs', () => {
  it('validates conversation stream input with valid payload', () => {
    const result = ConversationStreamInputSchema.safeParse({
      taskId: '550e8400-e29b-41d4-a716-446655440000',
      agentId: '550e8400-e29b-41d4-a716-446655440001',
      userPrompt: 'hello',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty conversation userPrompt', () => {
    const result = ConversationStreamInputSchema.safeParse({
      agentId: '550e8400-e29b-41d4-a716-446655440001',
      userPrompt: '',
    });
    expect(result.success).toBe(false);
  });

  it('accepts conversation attachments by uploaded id metadata', () => {
    const result = ConversationStreamInputSchema.safeParse({
      conversationId: '550e8400-e29b-41d4-a716-446655440000',
      agentId: '550e8400-e29b-41d4-a716-446655440001',
      userPrompt: 'read this',
      attachments: [{ id: 'attachment-1', name: 'notes.txt', mimeType: 'text/plain', size: 128 }],
    });
    expect(result.success).toBe(true);
  });

  it('accepts a structured review comment without duplicating it into prompt text', () => {
    const result = ConversationStreamInputSchema.safeParse({
      conversationId: '550e8400-e29b-41d4-a716-446655440000',
      agentId: '550e8400-e29b-41d4-a716-446655440001',
      userPrompt: '',
      attachments: [
        {
          kind: 'review-comment',
          id: 'review-1',
          filePath: 'src/example.ts',
          line: 12,
          side: 'added',
          comment: 'Trate o erro aqui.',
          hunk: '+ riskyCall();',
          revisionId: 'revision-1',
          diffVersion: 'diff-1',
        },
      ],
    });

    expect(result.success).toBe(true);
  });
});
