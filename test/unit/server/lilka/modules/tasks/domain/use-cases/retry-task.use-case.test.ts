import { describe, expect, it } from 'bun:test';
import { RetryTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/retry-task.use-case';

describe('RetryTaskUseCase', () => {
  it('resets failed task and dispatches execution', async () => {
    const failed = { id: 't-1', status: 'failed' };
    const pending = { id: 't-1', status: 'pending' as any };
    const findByIdCalls: string[] = [];
    let resetCalled = false;
    let executedId = '';
    let publishedEntity: any;

    const useCase = new RetryTaskUseCase(
      {
        findById: async (id: string) => {
          findByIdCalls.push(id);
          return findByIdCalls.length === 1 ? failed : pending;
        },
        resetForRetry: async () => {
          resetCalled = true;
        },
      } as any,
      {
        publishTask: (entity: any) => {
          publishedEntity = entity;
        },
      } as any,
      {
        execute: async (id: string) => {
          executedId = id;
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute('t-1');
    expect(result).toEqual(pending as any);
    expect(resetCalled).toBe(true);
    expect(publishedEntity).toEqual(pending as any);
    // execute is called fire-and-forget; let the microtask queue drain
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(executedId).toBe('t-1');
  });

  it('returns null when task is not failed', async () => {
    const useCase = new RetryTaskUseCase(
      { findById: async () => ({ id: 't-1', status: 'completed' }) } as any,
      {
        publishTask: () => {},
      } as any,
      { execute: async () => {} } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute('t-1');
    expect(result).toBeNull();
  });

  it('returns null when task does not exist', async () => {
    const useCase = new RetryTaskUseCase(
      { findById: async () => null } as any,
      {
        publishTask: () => {},
      } as any,
      { execute: async () => {} } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute('missing');
    expect(result).toBeNull();
  });
});
