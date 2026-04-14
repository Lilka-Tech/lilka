import { describe, expect, it } from 'bun:test';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';

const loggerStub = { info: () => {} } as any;

describe('QueryTriggersUseCase', () => {
  it('returns all triggers from repository', async () => {
    const triggers = [{ id: 't-1' }] as any;
    const useCase = new QueryTriggersUseCase(loggerStub, {
      findAll: async () => triggers,
    } as any);

    const result = await useCase.execute();
    expect(result).toBe(triggers);
  });
});
