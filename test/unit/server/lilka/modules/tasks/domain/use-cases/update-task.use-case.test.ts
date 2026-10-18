import { describe, expect, it, mock } from 'bun:test';
import { UpdateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/update-task.use-case';
import { TaskDto } from '@/server/lilka/tasks/inbound/dtos/task.dto';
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

  it('does not schedule hidden memory extraction when a task completes', async () => {
    const updated = { id: 'task-1', status: TaskStatus.COMPLETED, projectId: 'project-1', agencyId: 'agency-1' };
    const useCase = new UpdateTaskUseCase(
      { update: async () => updated } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
      undefined,
      undefined,
    );

    expect(await useCase.execute({ id: 'task-1', status: TaskStatus.COMPLETED } as any)).toEqual(updated as any);
  });
});

it('rejects task archive mutations while leaving persisted legacy metadata untouched', async () => {
  const write = mock(async () => ({}));
  const useCase = new UpdateTaskUseCase({ update: write } as never, {} as never);
  const id = '11111111-1111-4111-8111-111111111111';
  for (const archivedAt of [new Date(), null]) {
    expect(TaskDto.UpdateInput.safeParse({ id, archivedAt }).success).toBe(false);
    await expect(useCase.execute({ id, archivedAt } as never)).rejects.toThrow('archiving is no longer supported');
  }
  expect(write).not.toHaveBeenCalled();
});
