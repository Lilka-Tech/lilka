import { describe, expect, it } from 'bun:test';
import { CreateTasksUseCase } from '@/server/lilka/tasks/domain/use-cases/create-tasks.use-case';

describe('CreateTasksUseCase', () => {
  it('creates multiple tasks and dispatches independent ones', async () => {
    const created = [{ id: 't-1' }, { id: 't-2' }];
    let runIndependentArgs: any;

    const useCase = new CreateTasksUseCase(
      { createMany: async () => created } as any,
      {
        runIndependent: (tasks: any) => {
          runIndependentArgs = tasks;
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute([{ type: 'raw' }, { type: 'raw' }] as any);
    expect(result).toEqual(created as any);
    expect(runIndependentArgs).toEqual(created as any);
  });
});
