import { describe, expect, it } from 'bun:test';
import { ConversationsService } from '@/server/modules/conversations/domain/services/conversations.service';

describe('ConversationsService', () => {
  it('queries conversations with messages relation', async () => {
    let capturedArgs: any;

    const service = new ConversationsService({
      find: async (args: any) => {
        capturedArgs = args;
        return [];
      },
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => ({ ...data, id: 'conv-1' }),
    } as any);

    await service.queryConversations();
    expect(capturedArgs.relations).toContain('messages');
  });

  it('creates an empty conversation', async () => {
    let createData: any;

    const service = new ConversationsService({
      find: async () => [],
      findOne: async () => null,
      create: (data: any) => {
        createData = data;
        return data;
      },
      save: async (data: any) => ({ ...data, id: 'conv-1' }),
    } as any);

    await service.createConversation();
    expect(createData).toBeDefined();
  });
});
