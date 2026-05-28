import { describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { UpdateMessageUseCase } from '@/server/lilka/messages/domain/use-cases/update-message.use-case';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

describe('UpdateMessageUseCase', () => {
  it('deletes the conversation tail from the edited user message and returns the next prompt', async () => {
    const deletedFrom: string[] = [];
    const repo: any = {
      findById: async (id: string) => ({ id, role: MessageRole.USER, conversationId: 'conversation-1' }),
      deleteConversationMessagesFrom: async (message: { id: string }) => {
        deletedFrom.push(message.id);
        return 2;
      },
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new UpdateMessageUseCase(repo, logger);

    const result = await useCase.execute({ messageId: 'msg-1' as any, content: 'new content' });

    expect(deletedFrom).toEqual(['msg-1']);
    expect(result).toEqual({ conversationId: 'conversation-1', deletedCount: 2, nextContent: 'new content' } as any);
  });

  it('rejects task messages because revision only applies to conversations', async () => {
    const repo: any = {
      findById: async (id: string) => ({ id, role: MessageRole.USER, conversationId: null }),
      deleteConversationMessagesFrom: async () => 0,
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new UpdateMessageUseCase(repo, logger);
    await expect(useCase.execute({ messageId: 'msg-1' as any, content: 'x' })).rejects.toThrow(BadRequestException);
  });

  it('rejects assistant messages so only user prompts can be revised', async () => {
    const repo: any = {
      findById: async (id: string) => ({ id, role: MessageRole.ASSISTANT, conversationId: 'conversation-1' }),
      deleteConversationMessagesFrom: async () => 0,
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new UpdateMessageUseCase(repo, logger);
    await expect(useCase.execute({ messageId: 'msg-1' as any, content: 'x' })).rejects.toThrow(BadRequestException);
  });
});
