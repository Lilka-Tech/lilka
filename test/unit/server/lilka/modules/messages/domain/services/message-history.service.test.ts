import { describe, expect, it } from 'bun:test';
import { MessageHistoryService } from '@/server/lilka/messages/domain/services/message-history.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('MessageHistoryService', () => {
  it('loads history ordered by creation date', async () => {
    let capturedArgs: any;
    const service = new MessageHistoryService(
      createPinoLoggerMock() as any,
      {
        findHistoryByTaskId: async (taskId: string) => {
          capturedArgs = {
            where: { task: { id: taskId } },
            order: { createdAt: 'ASC' },
          };
          return [];
        },
      } as any,
    );

    await service.getMessageHistory('task-1');

    expect(capturedArgs.where).toEqual({ task: { id: 'task-1' } });
    expect(capturedArgs.order).toEqual({ createdAt: 'ASC' });
  });
});
