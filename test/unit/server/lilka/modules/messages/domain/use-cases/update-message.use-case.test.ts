import { describe, expect, it } from 'bun:test';
import { UpdateMessageUseCase } from '@/server/lilka/messages/domain/use-cases/update-message.use-case';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

describe('UpdateMessageUseCase', () => {
  it('updates a message with partial entity data and returns the entity', async () => {
    let updatedInput: any = null;
    const messageId = '00000000-0000-0000-0000-000000000001';
    const conversationId = '00000000-0000-0000-0000-000000000002';
    const repo: any = {
      updateMessage: async (id: string, data: any) => {
        updatedInput = { id, data };
        return { id, role: MessageRole.USER, content: data.content, input: data.input, conversationId };
      },
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new UpdateMessageUseCase(repo, logger, { resetTimer: () => {} } as any);

    const result = await useCase.execute({ id: messageId as any, content: 'new content', input: 'new content' });

    expect(updatedInput).toEqual({ id: messageId, data: { content: 'new content', input: 'new content' } });
    expect(result.id as string).toBe(messageId);
    expect(result.content).toBe('new content');
    expect(result.input).toBe('new content');
    expect(result.conversationId as string).toBe(conversationId);
  });

  it('does not fail a persisted edit when improvement signal capture fails', async () => {
    const messageId = '00000000-0000-0000-0000-000000000001';
    const conversationId = '00000000-0000-0000-0000-000000000002';
    const repo: any = {
      findById: async () => ({ id: messageId, role: MessageRole.USER, content: 'old', conversationId }),
      updateMessage: async (_id: string, data: any) => ({ id: messageId, role: MessageRole.USER, content: data.content, conversationId }),
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };
    const useCase = new UpdateMessageUseCase(
      repo,
      logger,
      { resetTimer: () => {} } as any,
      {
        create: async () => {
          throw new Error('signal unavailable');
        },
      } as any,
    );

    const result = await useCase.execute({ id: messageId as any, content: 'new content' });

    expect(result.content).toBe('new content');
  });
});
