import { describe, expect, it } from 'bun:test';
import { QueryCommandsUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands.use-case';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const projectId = '00000000-0000-0000-0000-000000000404';

describe('QueryCommandsUseCase', () => {
  it('queries all commands', async () => {
    const useCase = new QueryCommandsUseCase(loggerStub, {
      findAllCommands: async (scopeProjectId: string) => {
        expect(scopeProjectId).toBe(projectId);
        return [];
      },
    } as any);

    const commands = await useCase.execute(projectId);
    expect(commands).toEqual([]);
  });
});
