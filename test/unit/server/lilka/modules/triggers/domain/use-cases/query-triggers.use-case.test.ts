import { describe, expect, it } from 'bun:test';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {} } as any;

describe('QueryTriggersUseCase', () => {
  it('returns all triggers from repository', async () => {
    const triggers = [{ id: 't-1' }] as any;
    const useCase = new QueryTriggersUseCase(loggerStub, {
      findAllByProject: async () => triggers,
    } as any);

    const result = await useCase.execute('p-1');
    expect(result).toBe(triggers);
  });
});
