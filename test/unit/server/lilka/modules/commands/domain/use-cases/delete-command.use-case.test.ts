import { describe, expect, it } from 'bun:test';
import { DeleteCommandUseCase } from '@/server/lilka/commands/domain/use-cases/delete-command.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const commandId = '00000000-0000-0000-0000-000000000202' as UUID;
const projectId = '00000000-0000-0000-0000-000000000402' as UUID;

describe('DeleteCommandUseCase', () => {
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
