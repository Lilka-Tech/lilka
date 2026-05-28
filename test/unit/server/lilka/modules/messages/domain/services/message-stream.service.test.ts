import { describe, expect, it } from 'bun:test';
import { MessageStreamService } from '@/server/lilka/messages/domain/services/message-stream.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('MessageStreamService', () => {
  it('closes task message subscriptions after finish chunks', async () => {
    const service = new MessageStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeToTaskMessages('task-1');

    setTimeout(() => {
      service.publishTaskMessageChunk('task-1', { type: 'text-delta', text: 'partial' });
      service.publishTaskMessageChunk('task-1', { type: 'finish', finishReason: 'stop' });
      service.publishTaskMessageChunk('task-1', { type: 'text-delta', text: 'late' });
    }, 10);

    const first = await (iterator as any).next();
    const second = await (iterator as any).next();
    const terminal = await (iterator as any).next();

    expect(first.value.type).toBe('text-delta');
    expect(second.value.type).toBe('finish');
    expect(terminal.done).toBe(true);
  });

  it('closes task message subscriptions after error chunks', async () => {
    const service = new MessageStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeToTaskMessages('task-1');

    setTimeout(() => {
      service.publishTaskMessageChunk('task-1', { type: 'text-delta', text: 'partial' });
      service.publishTaskMessageChunk('task-1', { type: 'error', error: 'failed' });
      service.publishTaskMessageChunk('task-1', { type: 'text-delta', text: 'late' });
    }, 10);

    const first = await (iterator as any).next();
    const second = await (iterator as any).next();
    const terminal = await (iterator as any).next();

    expect(first.value.type).toBe('text-delta');
    expect(second.value.type).toBe('error');
    expect(terminal.done).toBe(true);
  });
});
