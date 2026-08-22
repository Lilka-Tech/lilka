import { describe, expect, it } from 'bun:test';
import { CreateTasksUseCase } from '@/server/lilka/tasks/domain/use-cases/create-tasks.use-case';

describe('CreateTasksUseCase', () => {
  it('creates multiple tasks and dispatches independent ones', async () => {
    const created = [
      { id: 't-1', dependsOnTaskId: null },
      { id: 't-2', dependsOnTaskId: null },
    ];
    const executedIds: string[] = [];

    const useCase = new CreateTasksUseCase(
      { createMany: async () => created } as any,
      {
        execute: async (id: string) => {
          executedIds.push(id);
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute([{ type: 'raw' }, { type: 'raw' }] as any);
    expect(result).toEqual(created as any);
    // fire-and-forget dispatch: let the microtask queue drain
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(executedIds).toEqual(['t-1', 't-2']);
  });

  it('skips tasks that depend on others', async () => {
    const created = [
      { id: 't-1', dependsOnTaskId: null },
      { id: 't-2', dependsOnTaskId: 't-1' },
    ];
    const executedIds: string[] = [];

    const useCase = new CreateTasksUseCase(
      { createMany: async () => created } as any,
      {
        execute: async (id: string) => {
          executedIds.push(id);
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    await useCase.execute([{ type: 'raw' }, { type: 'raw' }] as any);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(executedIds).toEqual(['t-1']);
  });
});
