import { describe, expect, it } from 'bun:test';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from '@/server/lilka/commands/domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;

describe('Commands use-cases', () => {
  describe('CreateCommandUseCase', () => {
    const commandId = '00000000-0000-0000-0000-000000000201' as UUID;
    const projectId = '00000000-0000-0000-0000-000000000401' as UUID;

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

  describe('DeleteCommandUseCase', () => {
    const commandId = '00000000-0000-0000-0000-000000000202' as UUID;
    const projectId = '00000000-0000-0000-0000-000000000402' as UUID;

    it('deletes a command via repository', async () => {
      let deletedId: UUID | undefined;
      const useCase = new DeleteCommandUseCase(loggerStub, {
        deleteCommand: async (scopeProjectId: UUID, id: UUID) => {
          expect(scopeProjectId).toBe(projectId);
          deletedId = id;
          return { id, name: 'deleted' };
        },
      } as any);

      const result = await useCase.execute(projectId, commandId);
      expect(deletedId).toBe(commandId);
      expect(result.id).toBe(commandId);
    });
  });

  describe('QueryCommandByIdUseCase', () => {
    const commandId = '00000000-0000-0000-0000-000000000203' as UUID;
    const missingCommandId = '00000000-0000-0000-0000-000000000204' as UUID;
    const projectId = '00000000-0000-0000-0000-000000000403' as UUID;

    it('queries a command by id', async () => {
      const useCase = new QueryCommandByIdUseCase(loggerStub, {
        findCommandById: async (scopeProjectId: UUID, id: UUID) => {
          expect(scopeProjectId).toBe(projectId);
          return { id, name: 'c' };
        },
      } as any);

      const command = await useCase.execute(projectId, commandId);
      expect(command?.id).toBe(commandId);
    });

    it('propagates errors if not found', async () => {
      const useCase = new QueryCommandByIdUseCase(loggerStub, {
        findCommandById: async () => {
          throw new Error('not found');
        },
      } as any);

      await expect(useCase.execute(projectId, missingCommandId)).rejects.toThrow();
    });
  });

  describe('UpdateCommandUseCase', () => {
    const commandId = '00000000-0000-0000-0000-000000000205' as UUID;
    const projectId = '00000000-0000-0000-0000-000000000405' as UUID;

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
});
