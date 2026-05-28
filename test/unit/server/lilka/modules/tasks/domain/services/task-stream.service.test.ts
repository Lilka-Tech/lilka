import { describe, expect, it } from 'bun:test';
import { TaskStreamService } from '@/server/lilka/tasks/domain/services/task-stream.service';
import { ConversationMessageType } from '@/server/shared/enums/conversations/conversation-message-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskStreamService', () => {
  it('publishes and subscribes to task progress chunks', async () => {
    const service = new TaskStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeToProgress('t-1');

    setTimeout(() => service.publishChunk({ taskId: 't-1', type: ConversationMessageType.STEP_START } as any), 10);

    const { value } = await (iterator as any).next();
    expect((value as any).taskId).toBe('t-1');
    expect((value as any).type).toBe(ConversationMessageType.STEP_START);
  });

  it('filters task progress chunks by task id', async () => {
    const service = new TaskStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeToProgress('t-match');

    setTimeout(() => {
      service.publishChunk({ taskId: 't-other', type: ConversationMessageType.STEP_START } as any);
      service.publishChunk({ taskId: 't-match', type: ConversationMessageType.STEP_START } as any);
    }, 10);

    const { value } = await (iterator as any).next();
    expect((value as any).taskId).toBe('t-match');
  });

  it('closes progress subscriptions after terminal chunks', async () => {
    const service = new TaskStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeToProgress('t-1');

    setTimeout(() => {
      service.publishChunk({ taskId: 't-1', type: ConversationMessageType.TEXT_DELTA, text: 'partial' } as any);
      service.publishChunk({ taskId: 't-1', type: ConversationMessageType.DONE } as any);
      service.publishChunk({ taskId: 't-1', type: ConversationMessageType.TEXT_DELTA, text: 'late' } as any);
    }, 10);

    const first = await (iterator as any).next();
    const second = await (iterator as any).next();
    const terminal = await (iterator as any).next();

    expect(first.value.type).toBe('text-delta');
    expect(second.value.type).toBe('done');
    expect(terminal.done).toBe(true);
  });
});
