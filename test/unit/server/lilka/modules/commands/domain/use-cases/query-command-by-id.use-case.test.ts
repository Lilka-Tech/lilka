import { describe, expect, it } from 'bun:test';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';

const loggerStub = { info: () => {} } as any;

describe('QueryCommandByIdUseCase', () => {
  it('queries a command by id', async () => {
    const useCase = new QueryCommandByIdUseCase(loggerStub, {
      findById: async (id: string) => ({ id, name: 'c' }),
    } as any);

    const command = await useCase.execute('cmd-1');
    expect(command?.id).toBe('cmd-1');
  });

  it('returns null if not found', async () => {
    const useCase = new QueryCommandByIdUseCase(loggerStub, {
      findById: async () => null,
    } as any);

    expect(await useCase.execute('missing')).toBeNull();
  });
});
