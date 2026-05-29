import { describe, expect, it } from 'bun:test';
import { QueryCommandsUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands.use-case';

const loggerStub = { info: () => {} } as any;

describe('QueryCommandsUseCase', () => {
  it('queries all commands', async () => {
    const useCase = new QueryCommandsUseCase(loggerStub, {
      findAllCommands: async () => [],
    } as any);

    const commands = await useCase.execute();
    expect(commands).toEqual([]);
  });
});
