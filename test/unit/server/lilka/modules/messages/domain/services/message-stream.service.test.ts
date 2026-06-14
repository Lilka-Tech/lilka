import { describe, expect, it } from 'bun:test';
import { MessageStreamService } from '@/server/lilka/messages/domain/services/message-stream.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('MessageStreamService', () => {
  it('emits task-scoped text, reasoning and tool chunks', async () => {
    const service = new MessageStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeTask('task-1') as unknown as AsyncIterator<unknown>;

    setTimeout(() => {
      service.publishTaskChunk('task-1', 'step-1', { type: 'text-delta', text: 'hello' });
      service.publishTaskChunk('task-1', 'step-1', { type: 'reasoning-delta', text: 'thinking' });
      service.publishTaskChunk('task-1', 'step-1', { type: 'tool-call', toolName: 'read_file', input: { path: 'a.ts' } });
      service.publishTaskChunk('task-1', 'step-1', { type: 'tool-result', toolName: 'read_file', output: 'ok' });
    }, 10);

    const first = await iterator.next();
    const second = await iterator.next();
    const third = await iterator.next();
    const fourth = await iterator.next();
    await iterator.return?.(undefined);

    expect(first.value).toMatchObject({ sequence: 1, taskId: 'task-1', stepId: 'step-1', type: 'text-delta', text: 'hello' });
    expect(second.value).toMatchObject({ sequence: 2, type: 'reasoning-delta', text: 'thinking' });
    expect(third.value).toMatchObject({ sequence: 3, type: 'tool-call', toolName: 'read_file', input: { path: 'a.ts' } });
    expect(fourth.value).toMatchObject({ sequence: 4, type: 'tool-result', toolName: 'read_file', output: 'ok' });
  });

  it('emits task-scoped subagent chunks', async () => {
    const service = new MessageStreamService(createPinoLoggerMock() as any);
    const iterator = service.subscribeTask('task-1') as unknown as AsyncIterator<unknown>;

    setTimeout(() => {
      service.publishTaskChunk('task-1', 'step-1', { type: 'subagent-text-delta', subagentId: 'sub-1', depth: 1, text: 'delegated' });
      service.publishTaskChunk('task-1', 'step-1', {
        type: 'subagent-tool-call',
        subagentId: 'sub-1',
        depth: 1,
        toolName: 'read_file',
        args: { path: 'a.ts' },
      });
    }, 10);

    const first = await iterator.next();
    const second = await iterator.next();
    await iterator.return?.(undefined);

    expect(first.value).toMatchObject({ sequence: 1, taskId: 'task-1', stepId: 'step-1', type: 'subagent-text-delta', subagentId: 'sub-1', text: 'delegated' });
    expect(second.value).toMatchObject({ sequence: 2, type: 'subagent-tool-call', subagentId: 'sub-1', toolName: 'read_file', args: { path: 'a.ts' } });
  });

  it('does not log each published chunk', () => {
    const logger = createPinoLoggerMock();
    const service = new MessageStreamService(logger as any);

    service.publishTaskChunk('task-1', 'step-1', { type: 'reasoning-delta', text: 'thinking' });
    service.publishTaskChunk('task-1', 'step-1', { type: 'text-delta', text: 'hello' });

    expect(logger.info).not.toHaveBeenCalled();
  });
});
