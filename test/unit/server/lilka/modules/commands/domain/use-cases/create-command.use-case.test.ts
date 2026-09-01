import { describe, expect, it } from 'bun:test';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const commandId = '00000000-0000-0000-0000-000000000201' as UUID;
const projectId = '00000000-0000-0000-0000-000000000401' as UUID;

describe('CreateCommandUseCase', () => {
  it('creates a command via repository', async () => {
    let savedData: any;

    const useCase = new CreateCommandUseCase(loggerStub, {
      findAllCommands: async () => [],
      createCommand: async (data: any) => {
        savedData = data;
        return { ...data, id: commandId };
      },
    } as any);

    const result = await useCase.execute({
      name: 'Test',
      description: 'A test command',
      projectId,
    });

    expect(savedData.name).toBe('Test');
    expect(savedData.projectId).toBe(projectId);
    expect(result.id).toBe(commandId);
  });

  it('rejects a duplicate name in the same project', async () => {
    const useCase = new CreateCommandUseCase(loggerStub, {
      findAllCommands: async () => [{ id: commandId, name: 'Deploy' }],
    } as any);

    await expect(useCase.execute({ name: ' deploy ', description: 'desc', projectId })).rejects.toThrow(/already exists/i);
  });
});
