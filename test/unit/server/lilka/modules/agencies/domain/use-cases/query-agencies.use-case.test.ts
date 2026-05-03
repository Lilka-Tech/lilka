import { describe, expect, it } from 'bun:test';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('QueryAgenciesUseCase', () => {
  it('returns all agencies from the repository', async () => {
    const repo = {
      findAll: async () => [{ id: 'a1' }, { id: 'a2' }],
    } as any;

    const useCase = new QueryAgenciesUseCase(createPinoLoggerMock() as any, repo);
    const [result, err] = await useCase.execute();

    expect(err).toBeNull();
    expect(result).toEqual([{ id: 'a1' }, { id: 'a2' }] as any);
  });

  it('returns empty array when repository has no agencies', async () => {
    const repo = { findAll: async () => [] } as any;
    const useCase = new QueryAgenciesUseCase(createPinoLoggerMock() as any, repo);
    const [result, err] = await useCase.execute();
    expect(err).toBeNull();
    expect(result).toEqual([]);
  });
});
