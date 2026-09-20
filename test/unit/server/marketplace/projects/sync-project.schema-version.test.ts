import { describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { SyncProjectUseCase } from '@server/api/projects/domain/use-cases/sync-project.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const logger = {
  info: () => undefined,
} as any;

describe('SyncProjectUseCase schemaVersion validation', () => {
  it('rejects snapshots with unsupported schema versions before membership checks', async () => {
    const repository = {
      findById: async () => {
        throw new Error('should not load project');
      },
      findMember: async () => {
        throw new Error('should not check membership');
      },
      updateSnapshotIfVersionMatches: async () => {
        throw new Error('should not update snapshot');
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    await expect(
      useCase.execute('user-1', {
        id: 'project-1',
        version: 1,
        snapshot: {
          ...EMPTY_PROJECT_SNAPSHOT,
          schemaVersion: 99,
        } as any,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects the removed V1 package format', async () => {
    const repository = {
      findById: async () => {
        throw new Error('should not load project');
      },
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    await expect(
      useCase.execute('user-1', {
        id: 'project-1',
        version: 1,
        snapshot: { ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 1 } as any,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('syncs only the current snapshot schema for members', async () => {
    const repository = {
      findById: async () => ({ id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT }),
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
      updateSnapshotIfVersionMatches: async (_id: string, expectedVersion: number, snapshot: typeof EMPTY_PROJECT_SNAPSHOT) => ({
        id: 'project-1',
        version: expectedVersion + 1,
        snapshot,
      }),
    } as any;
    const useCase = new SyncProjectUseCase(logger, repository);

    const nextSnapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        linkedAgentRefs: ['agent:agent-1'],
      },
    };

    await expect(
      useCase.execute('user-1', {
        id: 'project-1',
        version: 1,
        snapshot: nextSnapshot,
      }),
    ).resolves.toEqual({
      status: 'ok',
      version: 2,
      snapshot: nextSnapshot,
    });
  });
});
