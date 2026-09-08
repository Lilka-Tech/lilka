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
