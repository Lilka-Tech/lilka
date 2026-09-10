import { expect, it, mock } from 'bun:test';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';

it('journals task completion with task and trace identities, never tool identities', async () => {
  const append = mock(async () => {});
  const getOrCreateHarnessRef = mock(async (_project: string, type: string, id: string) => `${type}:${id}`);
  const service = new HarnessCheckpointService(
    { status: async () => ({ configured: true, state: 'dirty' }), append } as never,
    { getOrCreateHarnessRef } as never,
    { warn: mock() } as never,
  );
  const taskId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const traceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  await service.taskCompleted({
    id: taskId,
    projectId: 'project',
    debugTraceId: traceId,
    type: 'agency',
    status: 'completed',
    input: 'unchanged input',
    output: 'unchanged output',
    createdAt: new Date('2026-09-06T00:00:00Z'),
    updatedAt: new Date('2026-09-06T00:01:00Z'),
  } as never);
  expect(getOrCreateHarnessRef).toHaveBeenCalledWith('project', 'task', taskId);
  expect(getOrCreateHarnessRef).toHaveBeenCalledWith('project', 'trace', traceId);
  const event = (append.mock.calls[0] as any)[1];
  expect(event.entityRef).toBe(`task:${taskId}`);
  expect(event.payload.traceRef).toBe(`trace:${traceId}`);
  expect(event.payload.output).toBe('unchanged output');
});

it('journals a conversation as a complete snapshot with all messages and their tool activity', async () => {
  const append = mock(async () => {});
  const getOrCreateHarnessRef = mock(async (_project: string, type: string, id: string) => `${type}:${id}`);
  const service = new HarnessCheckpointService(
    { status: async () => ({ configured: true, state: 'dirty' }), append } as never,
    { getOrCreateHarnessRef } as never,
    { warn: mock() } as never,
  );
  const conversationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  await service.conversationCompleted({
    projectId: 'project',
    conversationId,
    title: 'Portable conversation',
    kind: 'agent',
    surface: 'chat',
    targetRef: 'agent:1',
    targetName: 'Agent',
    pinned: false,
    messages: [
      { id: 'm1', role: 'user', content: 'run the tool', input: 'run the tool', output: null, streamParts: null, createdAt: new Date('2026-09-06T00:00:00Z') },
      {
        id: 'm2',
        role: 'assistant',
        content: 'done',
        input: null,
        output: 'done',
        streamParts: [
          { type: 'tool-call', toolCallId: 't1', toolName: 'shell', input: { command: 'ls' } },
          { type: 'tool-result', toolCallId: 't1', output: { stdout: 'file.txt' } },
        ],
        createdAt: new Date('2026-09-06T00:01:00Z'),
      },
    ],
  } as never);
  const event = (append.mock.calls[0] as any)[1];
  // A conversation is a single complete snapshot, never a per-turn patch.
  expect(event.type).toBe('conversation');
  expect(event.payload.patch).toBeUndefined();
  expect(event.payload.ref).toBe(`conversation:${conversationId}`);
  expect(event.payload.messages).toHaveLength(2);
  // Tool activity is preserved on the assistant message.
  const toolParts = event.payload.messages[1].streamParts;
  expect(toolParts.map((part: { type: string }) => part.type)).toEqual(['tool-call', 'tool-result']);
  expect(toolParts[0].toolName).toBe('shell');
  // A deterministic id keeps the same file across turns (one file per conversation).
  const first = (append.mock.calls[0] as any)[1].id;
  await service.conversationCompleted({
    projectId: 'project',
    conversationId,
    title: 'Portable conversation',
    kind: 'agent',
    surface: 'chat',
    messages: [],
  } as never);
  expect((append.mock.calls[1] as any)[1].id).toBe(first);
});
