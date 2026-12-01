import { describe, expect, it } from 'bun:test';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';

describe('cancel task tree', () => {
  it('aborts dependent and spawned tasks once and preserves completed children', async () => {
    const tasks = new Map<string, any>([
      ['parent', { id: 'parent', status: TaskStatus.RUNNING }],
      ['dependent', { id: 'dependent', status: TaskStatus.PENDING, dependsOnTaskId: 'parent' }],
      ['spawned', { id: 'spawned', status: TaskStatus.RUNNING, spawnedByTaskId: 'parent', dependsOnTaskId: 'parent' }],
      ['completed', { id: 'completed', status: TaskStatus.COMPLETED, spawnedByTaskId: 'parent' }],
    ]);
    const aborted: string[] = [];
    const repo = {
      findById: async (id: string) => tasks.get(id),
      updateExecutionState: async (id: string, status: string) => {
        tasks.get(id).status = status;
      },
      findByDependsOnTaskId: async (id: string) => [...tasks.values()].filter((task) => task.dependsOnTaskId === id),
      findBySpawnedByTaskId: async (id: string) => [...tasks.values()].filter((task) => task.spawnedByTaskId === id),
    };
    const cancel = new CancelTaskUseCase(
      repo as any,
      { publishTask() {}, publish() {} } as any,
      { abort: (id: string) => aborted.push(id) } as any,
      { notifyUpdated() {} } as any,
      { debug() {}, warn() {}, error() {} } as any,
    );
    await cancel.execute('parent');
    expect(aborted.sort()).toEqual(['dependent', 'parent', 'spawned']);
    expect(tasks.get('completed').status).toBe(TaskStatus.COMPLETED);
    await cancel.execute('parent');
    expect(aborted).toHaveLength(3);
  });
});
