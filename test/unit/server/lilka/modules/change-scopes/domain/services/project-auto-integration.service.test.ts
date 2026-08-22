import { describe, expect, it } from 'bun:test';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';

function resolveSpawnRootTaskId(taskId: string, tasksById: Map<string, TaskEntity>): string {
  let currentId = taskId;
  while (true) {
    const parentId = tasksById.get(currentId)?.spawnedByTaskId;
    if (!parentId || !tasksById.has(parentId)) return currentId;
    currentId = parentId;
  }
}

function collectSpawnDescendants(rootTaskId: string, tasks: TaskEntity[]): TaskEntity[] {
  const byParent = new Map<string, TaskEntity[]>();
  for (const task of tasks) {
    if (!task.spawnedByTaskId) continue;
    const siblings = byParent.get(task.spawnedByTaskId) ?? [];
    siblings.push(task);
    byParent.set(task.spawnedByTaskId, siblings);
  }
  const descendants: TaskEntity[] = [];
  const walk = (parentId: string) => {
    for (const child of byParent.get(parentId) ?? []) {
      descendants.push(child);
      walk(child.id);
    }
  };
  walk(rootTaskId);
  return descendants;
}

function isSpawnChainComplete(rootTask: TaskEntity, tasks: TaskEntity[]): boolean {
  if (rootTask.status !== TaskStatus.COMPLETED) return false;
  return collectSpawnDescendants(rootTask.id, tasks).every((task) => task.status === TaskStatus.COMPLETED);
}

function makeTask(overrides: Partial<TaskEntity> & Pick<TaskEntity, 'id'>): TaskEntity {
  return {
    status: TaskStatus.COMPLETED,
    agencyId: 'agency-1',
    projectId: 'project-1',
    ...overrides,
  } as TaskEntity;
}

describe('project auto-integration spawn chain', () => {
  it('waits for the full spawned chain before treating integration as eligible', () => {
    const tasks = [
      makeTask({ id: 'root' }),
      makeTask({ id: 'child', spawnedByTaskId: 'root', status: TaskStatus.RUNNING }),
    ];
    const byId = new Map(tasks.map((task) => [task.id, task]));
    expect(resolveSpawnRootTaskId('child', byId)).toBe('root');
    expect(isSpawnChainComplete(tasks[0], tasks)).toBe(false);
    expect(isSpawnChainComplete(tasks[0], [tasks[0], makeTask({ id: 'child', spawnedByTaskId: 'root' })])).toBe(true);
  });

  it('does not group chat-created standalone tasks under another root', () => {
    const tasks = [makeTask({ id: 'chat-task' }), makeTask({ id: 'root' })];
    const byId = new Map(tasks.map((task) => [task.id, task]));
    expect(resolveSpawnRootTaskId('chat-task', byId)).toBe('chat-task');
    expect(collectSpawnDescendants('root', tasks)).toEqual([]);
  });
});
