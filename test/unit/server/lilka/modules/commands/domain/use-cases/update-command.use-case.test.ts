import { describe, expect, it } from 'bun:test';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';

const loggerStub = { info: () => {} } as any;

describe('UpdateCommandUseCase', () => {
  it('updates a command via repository', async () => {
    let updatedId: string | undefined;
    let updatedData: any;

    const repository = {
      updateCommand: async (id: string, data: any) => {
        updatedId = id;
        updatedData = data;
        return { id, ...data };
      },
    } as any;

    const useCase = new UpdateCommandUseCase(loggerStub, repository);

    const result = await useCase.execute('cmd-1', { name: 'new' });
    expect(updatedId).toBe('cmd-1');
    expect(updatedData.name).toBe('new');
    expect(result.id).toBe('cmd-1');
  });
});
