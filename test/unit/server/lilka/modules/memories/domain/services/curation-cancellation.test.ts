import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';

it('records budget cancellation as a system action and aborts the active executor', async () => {
  const task = { id: 'task', status: 'running' };
  const finalize = mock(async (input: any) => ({ task: { ...task, status: input.status } }));
  const abort = mock(() => {});
  const service = new CancelTaskUseCase(
    { findById: async () => task, findByDependsOnTaskId: async () => [], findBySpawnedByTaskId: async () => [] } as any,
    {} as any,
    { abort } as any,
    { notifyUpdated() {} } as any,
    { debug() {}, warn() {}, error() {} } as any,
    { finalize } as any,
  );
  await service.execute(task.id, { actorType: 'system', summary: 'Budget reached', reason: 'curation-budget-exceeded' });
  expect(finalize.mock.calls[0]?.[0]).toMatchObject({ actorType: 'system', reason: 'curation-budget-exceeded', status: 'cancelled' });
  expect(abort).toHaveBeenCalledWith(task.id);
});
