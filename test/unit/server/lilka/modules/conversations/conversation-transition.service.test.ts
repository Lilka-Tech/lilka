import { describe, expect, it } from 'bun:test';
import { ConversationTransitionService } from '@/server/lilka/conversations/domain/services/conversation-transition.service';
import type { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';

describe('ConversationTransitionService', () => {
  const service = new ConversationTransitionService();

  it('appends agent and model transitions after the latest message', () => {
    const conversation = {
      id: 'conversation-1',
      transitionLog: [],
      messages: [{ id: 'message-1', role: 'user', content: 'hi', createdAt: new Date() }],
    } as ConversationEntity;

    const next = service.append(conversation, { kind: 'agent-switch', from: 'Agent A', to: 'Agent B' }, conversation.messages ?? []);
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({
      kind: 'agent-switch',
      from: 'Agent A',
      to: 'Agent B',
      afterMessageId: 'message-1',
    });
  });
});
