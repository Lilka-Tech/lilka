import { describe, expect, it } from 'bun:test';
import { UpdateMessageUseCase } from '@/server/lilka/messages/domain/use-cases/update-message.use-case';

describe('UpdateMessageUseCase', () => {
  it('updates message content and returns the refreshed entity', async () => {
    const calls: string[] = [];
    const repo: any = {
      updateMessageContent: async (id: string, content: string) => {
        calls.push(`update:${id}:${content}`);
      },
      findById: async (id: string) => ({ id, content: 'new content' }),
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new UpdateMessageUseCase(repo, logger);

    const result = await useCase.execute({ messageId: 'msg-1', content: 'new content' });

    expect(calls).toEqual(['update:msg-1:new content']);
    expect(result).toEqual({ id: 'msg-1', content: 'new content' } as any);
  });

  it('returns null when the message was not found after update', async () => {
    const repo: any = {
      updateMessageContent: async () => {},
      findById: async () => null,
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new UpdateMessageUseCase(repo, logger);
    const result = await useCase.execute({ messageId: 'missing', content: 'x' });
    expect(result).toBeNull();
  });
});
