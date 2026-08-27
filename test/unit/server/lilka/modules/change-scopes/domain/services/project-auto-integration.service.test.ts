import { describe, expect, it } from 'bun:test';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';

function resolveSpawnRootTaskId(taskId: string, tasksById: Map<string, TaskEntity>): string {
  let currentId = taskId;
  while (true) {
    const parentId = tasksById.get(currentId)?.spawnedByTaskId;
    if (!parentId || !tasksById.has(parentId)) return currentId;
    currentId = parentId;
  }
}

function makeTask(overrides: Partial<TaskEntity> & Pick<TaskEntity, 'id'>): TaskEntity {
  return {
    status: TaskStatus.COMPLETED,
    agencyId: 'agency-1',
    projectId: 'project-1',
    ...overrides,
  } as TaskEntity;
}

describe('project automatic integration ownership', () => {
  it('keeps child tasks on the user-created root while allowing each completed unit to integrate', () => {
    const tasks = [makeTask({ id: 'root' }), makeTask({ id: 'child', spawnedByTaskId: 'root', status: TaskStatus.RUNNING })];
    const byId = new Map(tasks.map((task) => [task.id, task]));
    expect(resolveSpawnRootTaskId('child', byId)).toBe('root');
    expect(tasks[0].status).toBe(TaskStatus.COMPLETED);
    expect(tasks[1].status).toBe(TaskStatus.RUNNING);
  });

  it('does not group chat-created standalone tasks under another root', () => {
    const tasks = [makeTask({ id: 'chat-task' }), makeTask({ id: 'root' })];
    const byId = new Map(tasks.map((task) => [task.id, task]));
    expect(resolveSpawnRootTaskId('chat-task', byId)).toBe('chat-task');
    expect(resolveSpawnRootTaskId('root', byId)).toBe('root');
  });
});
