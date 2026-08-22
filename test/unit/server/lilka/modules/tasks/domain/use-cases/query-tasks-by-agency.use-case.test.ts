import { describe, expect, it } from 'bun:test';
import { QueryTasksByAgencyUseCase } from '@/server/lilka/tasks/domain/use-cases/query-tasks-by-agency.use-case';

describe('QueryTasksByAgencyUseCase', () => {
  it('delegates to TaskRepository.findByAgencyId', async () => {
    let receivedId = '';
    const useCase = new QueryTasksByAgencyUseCase(
      {
        findByAgencyId: async (id: string) => {
          receivedId = id;
          return [];
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute('agency-1');
    expect(result).toEqual([]);
    expect(receivedId).toBe('agency-1');
  });
});
