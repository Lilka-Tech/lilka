import { describe, expect, it } from 'bun:test';
import { RetryTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/retry-task.use-case';

describe('RetryTaskUseCase', () => {
  it('delegates to TaskExecutionService.retryTask', async () => {
    const retried = { id: 't-1', status: 'pending' };
    let receivedId = '';
    const useCase = new RetryTaskUseCase(
      {
        retryTask: async (id: string) => {
          receivedId = id;
          return retried;
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute('t-1');
    expect(result).toEqual(retried as any);
    expect(receivedId).toBe('t-1');
  });

  it('returns null when retry fails', async () => {
    const useCase = new RetryTaskUseCase(
      { retryTask: async () => null } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute('missing');
    expect(result).toBeNull();
  });
});
