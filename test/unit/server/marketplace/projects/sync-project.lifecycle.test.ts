import { describe, expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SyncProjectUseCase } from '@server/api/projects/domain/use-cases/sync-project.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const logger = {
  info: () => undefined,
} as any;

async function withTimerGuards<T>(action: () => Promise<T>): Promise<{ result: T; scheduledTimers: string[] }> {
  const scheduledTimers: string[] = [];
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;

  (globalThis as any).setInterval = () => {
    scheduledTimers.push('setInterval');
    return 0;
  };
  (globalThis as any).setTimeout = () => {
    scheduledTimers.push('setTimeout');
    return 0;
  };

  try {
    return { result: await action(), scheduledTimers };
  } finally {
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
  }
}

describe('SyncProjectUseCase lifecycle', () => {
  it('does not schedule background timers from construction or explicit sync execution', async () => {
    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        linkedAgentRefs: ['agent:agent-1'],
      },
    };
    const repository = {
      findById: async () => ({ id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => ({
        id: 'project-1',
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;

    const { result, scheduledTimers } = await withTimerGuards(async () => {
      const useCase = new SyncProjectUseCase(logger, repository);
      return useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: nextSnapshot });
    });

    expect(result).toEqual({ status: 'ok', version: 2, snapshot: nextSnapshot });
    expect(scheduledTimers).toEqual([]);
  });

  it('propagates repository failures instead of swallowing failed sync attempts', async () => {
    const failure = new Error('snapshot write failed');
    const repository = {
      findById: async () => ({ id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async () => {
        throw failure;
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    await expect(useCase.execute('user-1', { id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT })).rejects.toThrow(failure);
  });

  it('keeps the local Lilka project module free of the deleted proxy sync lifecycle', async () => {
    const moduleSource = await readFile(join(process.cwd(), 'src/server/lilka/projects/projects.module.ts'), 'utf8');

    expect(moduleSource).not.toContain('SyncProjectsUseCase');
    expect(moduleSource).not.toContain('ProjectSyncApiAdapter');
    expect(moduleSource).not.toContain('ProjectSyncContract');
  });
});
