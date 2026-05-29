import { describe, expect, it } from 'bun:test';
import { DeleteCommandUseCase } from '@/server/lilka/commands/domain/use-cases/delete-command.use-case';

const loggerStub = { info: () => {} } as any;

describe('DeleteCommandUseCase', () => {
  it('deletes a command via repository', async () => {
    let deletedId: string | undefined;

    const useCase = new DeleteCommandUseCase(loggerStub, {
      deleteCommand: async (id: string) => {
        deletedId = id;
        return { id, name: 'deleted' };
      },
    } as any);

    const result = await useCase.execute('cmd-1');
    expect(deletedId).toBe('cmd-1');
    expect(result.id).toBe('cmd-1');
  });
});
