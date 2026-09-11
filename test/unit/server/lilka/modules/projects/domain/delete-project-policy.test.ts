import { describe, expect, it, mock } from 'bun:test';
import { homedir } from 'node:os';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';

const logger = { debug: mock(() => undefined), info: mock(() => undefined), warn: mock(() => undefined), error: mock(() => undefined) };

/**
 * A manager stub that reports no registered entity metadata, so the cascade
 * treats every owned-resource table as absent and only the raw-SQL cleanup and
 * final project delete run. This isolates the orchestration contract without a
 * database.
 */
function emptyManager() {
  const calls: string[] = [];
  const manager = {
    connection: { entityMetadatas: [] },
    query: mock(async (sql: string) => {
      calls.push(sql);
      return [];
    }),
    getRepository: mock(() => ({ delete: mock(async () => calls.push('DELETE project')) })),
  };
  return { manager, calls };
}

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

  it('unlinks conversations inside the same transaction and deletes the project last', async () => {
    const { manager, calls } = emptyManager();
    const useCase = new DeleteProjectUseCase(
      logger as never,
      { findById: mock(async () => ({ id: 'project', localFolderPath: '/tmp/project' })) } as never,
      { transaction: mock(async (work: (manager: typeof manager) => Promise<void>) => work(manager)) } as never,
    );

    await useCase.execute('project');

    expect(calls.some((sql) => sql.includes('UPDATE conversation_entity SET projectId = NULL'))).toBe(true);
    expect(calls.at(-1)).toBe('DELETE project');
  });
});
