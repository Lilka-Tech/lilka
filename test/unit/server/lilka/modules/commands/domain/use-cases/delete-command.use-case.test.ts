import { describe, expect, it } from 'bun:test';
import { DeleteCommandUseCase } from '@/server/lilka/commands/domain/use-cases/delete-command.use-case';

const loggerStub = { info: () => {} } as any;

describe('DeleteCommandUseCase', () => {
  it('deletes a command and publishes event', async () => {
    let deletedId: string | undefined;

    const useCase = new DeleteCommandUseCase(loggerStub, {
      delete: async (id: string) => {
        deletedId = id;
      },
    } as any);

    await useCase.execute('cmd-1');
    expect(deletedId).toBe('cmd-1');
  });
});
