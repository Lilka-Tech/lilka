import { describe, expect, it } from 'bun:test';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {} } as any;
const commandId = '00000000-0000-0000-0000-000000000205' as UUID;

describe('UpdateCommandUseCase', () => {
  it('updates a command via repository', async () => {
    let updatedId: UUID | undefined;
    let updatedData: any;

    const repository = {
      updateCommand: async (id: UUID, data: any) => {
        updatedId = id;
        updatedData = data;
        return { id, ...data };
      },
    } as any;

    const useCase = new UpdateCommandUseCase(loggerStub, repository);

    const result = await useCase.execute(commandId, { name: 'new' });
    expect(updatedId).toBe(commandId);
    expect(updatedData.name).toBe('new');
    expect(result.id).toBe(commandId);
  });
});
