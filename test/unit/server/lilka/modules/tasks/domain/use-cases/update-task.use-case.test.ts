import { describe, expect, it, mock } from 'bun:test';
import { UpdateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/update-task.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';

describe('UpdateTaskUseCase', () => {
  it('updates a task via the repository', async () => {
    const updated = { id: 't-1', input: 'new input' };
    const useCase = new UpdateTaskUseCase({ update: async () => updated } as any, { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any);

    const result = await useCase.execute({ id: 't-1', input: 'new input' } as any);
    expect(result).toEqual(updated as any);
  });

  it('returns null when task is not found', async () => {
    const useCase = new UpdateTaskUseCase({ update: async () => null } as any, { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any);

    const result = await useCase.execute({ id: 'missing' } as any);
    expect(result).toBeNull();
  });

  it('schedules project memory extraction when a task completes', async () => {
    const scheduleLinkedTask = mock(async () => undefined);
    const updated = { id: 'task-1', status: TaskStatus.COMPLETED, projectId: 'project-1', agencyId: 'agency-1' };
    const useCase = new UpdateTaskUseCase(
      { update: async () => updated } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
      undefined,
      undefined,
      { get: () => ({ scheduleLinkedTask }) } as any,
    );

    await useCase.execute({ id: 'task-1', status: TaskStatus.COMPLETED } as any);

    expect(scheduleLinkedTask).toHaveBeenCalledWith('task-1');
  });
});
