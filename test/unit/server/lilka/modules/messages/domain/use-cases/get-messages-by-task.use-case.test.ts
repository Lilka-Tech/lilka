import { describe, expect, it } from 'bun:test';
import { GetMessagesByTaskUseCase } from '@/server/lilka/messages/domain/use-cases/get-messages-by-task.use-case';

describe('GetMessagesByTaskUseCase', () => {
  it('returns messages from history service', async () => {
    const messages = [{ id: 'm-1', role: 'user', content: 'hi' }];
    let capturedTaskId = '';
    const historyService: any = {
      getMessageHistory: async (taskId: string) => {
        capturedTaskId = taskId;
        return messages as any;
      },
    };
    const logger: any = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new GetMessagesByTaskUseCase(historyService, logger);
    const result = await useCase.execute('task-123');

    expect(capturedTaskId).toBe('task-123');
    expect(result).toEqual(messages as any);
  });
});
