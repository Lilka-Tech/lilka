import { describe, expect, it } from 'bun:test';
import { MessageStreamService } from '@/server/lilka/messages/domain/services/message-stream.service';
import { desktopStreamBudget } from '@/server/lilka/messages/domain/services/stream-resource-budget';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createJournal(pages: Array<Record<string, unknown>>) {
  let index = 0;
  return {
    readTaskParts: async () => pages[Math.min(index++, pages.length - 1)] ?? { executionId: null, events: [], watermark: 0, terminal: false, gap: false },
  };
}

function part(sequence: number, payload: Record<string, unknown>, executionId = 'exec-1') {
  return {
    id: `${executionId}:${sequence}`,
    executionId,
    sequence,
    taskId: 'task-1',
    stepId: 'step-1',
    modelCallId: 'call-1',
    createdAt: new Date().toISOString(),
    payload,
  };
}

describe('MessageStreamService durable replay', () => {
  it('replays every chunk type and preserves subagent metadata', async () => {
    const events = [
      part(3, { type: 'text-delta', text: 'hello' }),
      part(4, { type: 'reasoning-delta', text: 'thinking' }),
      part(5, { type: 'tool-call', toolName: 'read_file', input: { path: 'a.ts' } }),
      part(6, { type: 'subagent-done', subagentId: 'sub-1', depth: 1, role: 'reviewer' }),
    ];
    const service = new MessageStreamService(
      createPinoLoggerMock() as never,
      createJournal([
        { executionId: 'exec-1', events, watermark: 6, terminal: true, gap: false },
        { executionId: 'exec-1', events: [], watermark: 6, terminal: true, gap: false },
      ]) as never,
    );
    const iterator = service.subscribeTask('task-1') as unknown as AsyncIterator<Record<string, unknown>>;
    expect((await iterator.next()).value).toMatchObject({ executionId: 'exec-1', sequence: 3, type: 'text-delta' });
    expect((await iterator.next()).value).toMatchObject({ type: 'reasoning-delta' });
    expect((await iterator.next()).value).toMatchObject({ type: 'tool-call', input: { path: 'a.ts' } });
    expect((await iterator.next()).value).toMatchObject({ type: 'subagent-done', subagentId: 'sub-1', depth: 1, role: 'reviewer' });
    expect((await iterator.next()).value).toMatchObject({ type: 'stream-terminal', terminalWatermark: 6 });
  });

  it('rejects an epoch-less stale cursor after restart and replays from zero', async () => {
    const service = new MessageStreamService(
      createPinoLoggerMock() as never,
      createJournal([
        { executionId: 'exec-new', events: [], watermark: 0, terminal: false, gap: false },
        { executionId: 'exec-new', events: [part(2, { type: 'text-delta', text: 'replayed' }, 'exec-new')], watermark: 2, terminal: false, gap: false },
      ]) as never,
    );
    const iterator = service.subscribeTask('task-1', undefined, { fromSequence: 99 }) as unknown as AsyncIterator<Record<string, unknown>>;
    expect((await iterator.next()).value).toMatchObject({ type: 'stream-resync-required', executionId: 'exec-new' });
    expect((await iterator.next()).value).toMatchObject({ sequence: 2, text: 'replayed' });
    await iterator.return?.();
  });

  it('signals a durable retention gap instead of silently continuing', async () => {
    const service = new MessageStreamService(
      createPinoLoggerMock() as never,
      createJournal([{ executionId: 'exec-1', events: [], watermark: 8, terminal: false, gap: true }]) as never,
    );
    const iterator = service.subscribeTask('task-1', undefined, { executionId: 'exec-1', fromSequence: 4 }) as unknown as AsyncIterator<
      Record<string, unknown>
    >;
    expect((await iterator.next()).value).toMatchObject({ type: 'stream-gap', sequence: 4, recoverySequence: 0 });
    expect((await iterator.next()).done).toBe(true);
  });

  it('does not persist or log from the compatibility publisher', () => {
    const logger = createPinoLoggerMock();
    const journal = createJournal([]);
    const service = new MessageStreamService(logger as never, journal as never);
    service.publishTaskChunk('task-1', 'step-1', { type: 'text-delta', text: 'hello' });
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('removes the abort listener after every completed poll', async () => {
    let listeners = 0;
    const signal = {
      aborted: false,
      addEventListener: () => {
        listeners += 1;
      },
      removeEventListener: () => {
        listeners -= 1;
      },
    };
    const service = new MessageStreamService(createPinoLoggerMock() as never, createJournal([]) as never);
    for (let index = 0; index < 100; index += 1) {
      await (service as unknown as { waitForPoll: (signal: AbortSignal, delay: number) => Promise<void> }).waitForPoll(signal as never, 0);
      expect(listeners).toBe(0);
    }
  });
});

it('SC22 cancels an observer blocked in storage while keeping the uncancellable read charged until settlement', async () => {
  let finishRead!: (value: any) => void;
  const gate = new Promise<any>((resolve) => {
    finishRead = resolve;
  });
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const service = new MessageStreamService(createPinoLoggerMock() as any, { readTaskParts: () => gate } as any);
  const abort = new AbortController();
  const iterator = service.subscribeTask('task', abort.signal)[Symbol.asyncIterator]();
  const next = iterator.next();
  await Promise.resolve();
  expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(baseline);
  abort.abort(new Error('fixture cancelled'));
  expect((await next).done).toBe(true);
  expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(baseline);
  finishRead({ executionId: null, events: [], watermark: 0, terminal: false, gap: false });
  await Promise.resolve();
  await Promise.resolve();
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});
