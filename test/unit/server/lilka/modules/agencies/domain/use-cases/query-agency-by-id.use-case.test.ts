import { describe, expect, it } from 'bun:test';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('QueryAgencyByIdUseCase', () => {
  it('returns agency when found', async () => {
    const repo = {
      findById: async (id: string) => ({ id, name: 'A' }),
    } as any;

    const useCase = new QueryAgencyByIdUseCase(createPinoLoggerMock() as any, repo);
    const result = await useCase.execute('a1' as any);
    expect(result).toEqual({ id: 'a1', name: 'A' } as any);
  });
});
