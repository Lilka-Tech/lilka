import { describe, expect, it } from 'bun:test';
import { GetMessagesByTaskUseCase } from '@/server/lilka/messages/domain/use-cases/get-messages-by-task.use-case';

describe('GetMessagesByTaskUseCase', () => {
  it('returns messages from repository', async () => {
    const messages = [{ id: 'm-1', role: 'user', content: 'hi' }];
    let capturedTaskId = '';
    const repository: any = {
      findHistoryByTaskId: async (taskId: string) => {
        capturedTaskId = taskId;
        return messages as any;
      },
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new GetMessagesByTaskUseCase(repository, logger);
    const result = await useCase.execute('550e8400-e29b-41d4-a716-446655440000');

    expect(capturedTaskId).toBe('550e8400-e29b-41d4-a716-446655440000');
    expect(result).toEqual(messages as any);
  });
});
