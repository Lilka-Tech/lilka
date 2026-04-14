import { describe, expect, it } from 'bun:test';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';

describe('QueryAgencyByIdUseCase', () => {
  it('returns agency when found', async () => {
    const repo = {
      findById: async (id: string) => ({ id, name: 'A' }),
    } as any;

    const useCase = new QueryAgencyByIdUseCase(repo);
    const result = await useCase.execute('a1');
    expect(result).toEqual({ id: 'a1', name: 'A' } as any);
  });

  it('returns null when not found', async () => {
    const repo = { findById: async () => null } as any;
    const useCase = new QueryAgencyByIdUseCase(repo);
    const result = await useCase.execute('missing');
    expect(result).toBeNull();
  });
});
