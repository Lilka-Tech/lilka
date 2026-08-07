import { describe, expect, it } from 'bun:test';
import { ConversationResponseSchema, UpdateConversationSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

function baseConversation(messages: unknown[]) {
  return {
    id: crypto.randomUUID(),
    title: 'Conversa',
    kind: ConversationKind.AGENT,
    surface: ConversationSurface.CHAT,
    createdAt: new Date(),
    updatedAt: new Date(),
    messages,
  };
}

describe('ConversationResponseSchema (persisted content shapes)', () => {
  it('accepts the persisted archived state and its update command', () => {
    const archived = ConversationResponseSchema.safeParse({ ...baseConversation([]), archived: true });
    const update = UpdateConversationSchema.safeParse({ id: crypto.randomUUID(), archived: true });
    expect(archived.success).toBe(true);
    expect(update.success).toBe(true);
  });

  it('accepts a plain text user message and a string assistant message', () => {
    const result = ConversationResponseSchema.safeParse(
      baseConversation([
        { id: crypto.randomUUID(), role: MessageRole.USER, content: [{ type: 'text', text: 'olá' }], createdAt: new Date() },
        { id: crypto.randomUUID(), role: MessageRole.ASSISTANT, content: 'resposta', createdAt: new Date() },
      ]),
    );
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.messages).toHaveLength(2);
  });

  it('accepts a user message with a persisted file/URL reference part (parser shape)', () => {
    const result = ConversationResponseSchema.safeParse(
      baseConversation([
        {
          id: crypto.randomUUID(),
          role: MessageRole.USER,
          content: [
            { type: 'text', text: 'veja' },
            { type: 'file', mediaType: 'text/plain', url: 'file:///src/foo.ts', delivery: 'text' },
          ],
          createdAt: new Date(),
        },
      ]),
    );
    expect(result.success).toBe(true);
  });

  it('accepts a user message with a resolved attachment part (resolver shape)', () => {
    const result = ConversationResponseSchema.safeParse(
      baseConversation([
        {
          id: crypto.randomUUID(),
          role: MessageRole.USER,
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              url: 'data:image/png;base64,AAAA',
              delivery: 'native',
              dataUrl: 'data:image/png;base64,AAAA',
              name: 'foto.png',
              path: '/tmp/foto.png',
              size: 1234,
            },
          ],
          createdAt: new Date(),
        },
      ]),
    );
    expect(result.success).toBe(true);
  });
});
