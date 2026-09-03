import { describe, expect, it } from 'bun:test';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const commandId = '00000000-0000-0000-0000-000000000205' as UUID;
const projectId = '00000000-0000-0000-0000-000000000405' as UUID;

describe('UpdateCommandUseCase', () => {
  it('updates a command via repository', async () => {
    let updatedId: UUID | undefined;
    let updatedData: any;

    const repository = {
      findAllCommands: async () => [],
      updateCommand: async (scopeProjectId: UUID, id: UUID, data: any) => {
        expect(scopeProjectId).toBe(projectId);
        updatedId = id;
        updatedData = data;
        return { id, ...data };
      },
    } as any;

    const useCase = new UpdateCommandUseCase(loggerStub, repository);

    const result = await useCase.execute(projectId, commandId, { name: 'new' });
    expect(updatedId).toBe(commandId);
    expect(updatedData.name).toBe('new');
    expect(result.id).toBe(commandId);
  });

  it('rejects renaming to an existing name in the same project', async () => {
    const repository = {
      findAllCommands: async () => [
        { id: commandId, name: 'Build' },
        { id: 'other-command', name: 'Deploy' },
      ],
    } as any;
    const useCase = new UpdateCommandUseCase(loggerStub, repository);

    await expect(useCase.execute(projectId, commandId, { name: 'DEPLOY' })).rejects.toThrow(/already exists/i);
  });
});
