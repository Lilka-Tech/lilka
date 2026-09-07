import { describe, expect, it, mock } from 'bun:test';
import { homedir } from 'node:os';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';

const logger = { debug: mock(() => undefined), info: mock(() => undefined), warn: mock(() => undefined), error: mock(() => undefined) };

describe('DeleteProjectUseCase lifecycle policy', () => {
  it('protects the Default/Home project without starting destructive work', async () => {
    const transaction = mock(async () => undefined);
    const useCase = new DeleteProjectUseCase(
      logger as never,
      { findById: mock(async () => ({ id: 'home', localFolderPath: homedir() })) } as never,
      { transaction } as never,
    );

    await expect(useCase.execute('home')).rejects.toThrow('Default/Home');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('unlinks conversations inside the same transaction as project cleanup', async () => {
    const calls: string[] = [];
    const manager = {
      query: mock(async (sql: string) => calls.push(sql)),
      getRepository: mock(() => ({ delete: mock(async () => calls.push('DELETE project')) })),
    };
    const useCase = new DeleteProjectUseCase(
      logger as never,
      { findById: mock(async () => ({ id: 'project', localFolderPath: '/tmp/project' })) } as never,
      { transaction: mock(async (work: (manager: typeof manager) => Promise<void>) => work(manager)) } as never,
    );

    await useCase.execute('project');

    expect(calls[0]).toContain('UPDATE conversation_entity SET projectId = NULL');
    expect(calls.at(-1)).toBe('DELETE project');
  });
});
