import { describe, expect, it } from 'bun:test';
import { ConversationsRouter } from '@/server/modules/conversations/inbound/routers/conversations.router';

describe('ConversationsRouter', () => {
  it('delegates queryConversations to service', async () => {
    const conversations = [{ id: '1' }] as any[];

    const router = new ConversationsRouter({
      queryConversations: async () => conversations,
    } as any);

    const result = await router.queryConversations();
    expect(result).toEqual(conversations);
  });
});
