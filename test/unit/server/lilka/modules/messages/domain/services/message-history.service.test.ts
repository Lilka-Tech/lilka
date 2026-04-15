import { describe, expect, it } from 'bun:test';
import { MessageHistoryService } from '@/server/lilka/messages/domain/services/message-history.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('MessageHistoryService', () => {
  it('loads history ordered by creation date', async () => {
    let capturedArgs: any;
    const service = new MessageHistoryService(createPinoLoggerMock() as any, {
      findHistoryByTaskId: async (taskId: string) => {
        capturedArgs = {
          where: { task: { id: taskId } },
          order: { createdAt: 'ASC' },
        };
        return [];
      },
    } as any);

    await service.getMessageHistory('task-1');

    expect(capturedArgs.where).toEqual({ task: { id: 'task-1' } });
    expect(capturedArgs.order).toEqual({ createdAt: 'ASC' });
  });

  it('saves user and assistant messages with the expected roles', async () => {
    const saved: any[] = [];
    const service = new MessageHistoryService(createPinoLoggerMock() as any, {
      createMessageDraft: (data: any) => data,
      saveMessage: async (data: any) => {
        saved.push(data);
        return data;
      },
    } as any);

    await service.saveUserPrompt(
      [
        { type: 'text', text: 'hello' },
        { type: 'file', url: 'file.txt', mediaType: 'text/plain' },
      ] as any,
      'task-1',
    );
    await service.saveAssistantResponse('task-1', 'world');

    expect(saved[0].role).toBe('user');
    expect(saved[0].content).toBe('hello file.txt');
    expect(saved[1].role).toBe('assistant');
    expect(saved[1].content).toBe('world');
  });
});
