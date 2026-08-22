import { describe, expect, it } from 'bun:test';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const commandId = '00000000-0000-0000-0000-000000000203' as UUID;
const missingCommandId = '00000000-0000-0000-0000-000000000204' as UUID;
const projectId = '00000000-0000-0000-0000-000000000403' as UUID;

describe('QueryCommandByIdUseCase', () => {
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

  it('returns null if not found', async () => {
    const useCase = new QueryCommandByIdUseCase(loggerStub, {
      findCommandById: async () => {
        throw new Error('not found');
      },
    } as any);

    expect(useCase.execute(projectId, missingCommandId)).rejects.toThrow();
  });
});
