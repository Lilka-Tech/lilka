import { describe, expect, it } from 'bun:test';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';

function fixture() {
  let trace: any = null;
  const events: any[] = [];
  const closed: any[] = [];
  const repository = {
    findOneBy: async () => trace,
    create: (value: any) => ({ id: 'trace-1', ...value }),
    save: async (value: any) => {
      trace = value;
      return value;
    },
    update: async (_id: string, value: any) => {
      Object.assign(trace, value);
    },
  };
  const writer = new HookLifecycleTraceWriter(
    { getRepository: () => repository } as any,
    {
      appendExecutionEvent: async (_id: string, event: any) => events.push(event),
      closeExecution: async (id: string, status: string) => {
        closed.push({ id, status });
        trace.status = status;
      },
    } as any,
  );
  return { writer, events, closed, getTrace: () => trace };
}
const boundary: any = { boundary: 'turn', phase: 'before', projectId: 'project-a', runId: 'run-a', operationId: 'op-a' };
const runtime: any = { hookExecutionId: 'hook-run', actionId: 'action-a', attempt: 1, status: 'failed', errorCode: 'HOOK_ACTION_FAILED' };

describe('hook lifecycle trace terminal state', () => {
  it('retains the original tool correlation when parallel callbacks share one run', async () => {
    const f = fixture();
    await Promise.all([
      f.writer.record({ ...runtime, hookExecutionId: 'hook-one' }, { ...boundary, boundary: 'tool', operationId: 'tool-one' }),
      f.writer.record({ ...runtime, hookExecutionId: 'hook-two' }, { ...boundary, boundary: 'tool', operationId: 'tool-two' }),
    ]);
    expect(f.events.map((event) => event.toolCallId)).toEqual(['tool-one', 'tool-two']);
    expect(f.events.map((event) => event.payload.hookExecutionId)).toEqual(['hook-one', 'hook-two']);
  });
  it.each(['error', 'cancel', 'after'])('closes a preturn trace on run %s without inventing a conversation', async (phase) => {
    const f = fixture();
    await f.writer.record(runtime, boundary);
    await f.writer.flush({ ...boundary, boundary: 'run', phase });
    expect(f.closed).toEqual([{ id: 'trace-1', status: phase === 'error' ? 'failed' : phase === 'cancel' ? 'cancelled' : 'completed' }]);
    expect(f.getTrace().conversationId).toBeNull();
    await f.writer.flush({ ...boundary, boundary: 'run', phase });
    expect(f.closed).toHaveLength(1);
    expect(f.events).toHaveLength(1);
  });
  it('binds an existing conversation once the trusted lifecycle supplies it', async () => {
    const f = fixture();
    await f.writer.record(runtime, boundary);
    await f.writer.flush({ ...boundary, boundary: 'run', phase: 'after', conversationId: 'conversation-a' });
    expect(f.getTrace().conversationId).toBe('conversation-a');
  });
  it('does not create a trace just to close an operation with no hook events', async () => {
    const f = fixture();
    await f.writer.flush({ ...boundary, boundary: 'run', phase: 'after' });
    expect(f.getTrace()).toBeNull();
  });
});
