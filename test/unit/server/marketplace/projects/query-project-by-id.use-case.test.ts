import { describe, expect, it } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { QueryProjectByIdUseCase } from '@server/api/projects/domain/use-cases/query-project-by-id.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const logger = {
  info: () => undefined,
} as any;

const project = {
  id: 'project-1',
  name: 'Shared workspace',
  emoji: null,
  description: null,
  visibility: 'shared',
  ownerId: 'owner-1',
  inviteCode: 'invite',
  snapshot: EMPTY_PROJECT_SNAPSHOT,
  version: 1,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('QueryProjectByIdUseCase', () => {
  it('returns a project for members', async () => {
    const repository = {
      findById: async () => project,
      findMember: async () => ({ projectId: 'project-1', userId: 'user-1', role: 'non_manager' }),
    } as any;
    const useCase = new QueryProjectByIdUseCase(logger, repository);

    await expect(useCase.execute('user-1', 'project-1')).resolves.toBe(project);
  });

  it('rejects users who are not project members', async () => {
    const repository = {
      findById: async () => project,
      findMember: async () => null,
    } as any;
    const useCase = new QueryProjectByIdUseCase(logger, repository);

    await expect(useCase.execute('user-2', 'project-1')).rejects.toThrow(NotFoundException);
  });

  it('rejects unknown projects', async () => {
    const repository = {
      findById: async () => null,
      findMember: async () => {
        throw new Error('should not check membership');
      },
    } as any;
    const useCase = new QueryProjectByIdUseCase(logger, repository);

    await expect(useCase.execute('user-1', 'missing-project')).rejects.toThrow(NotFoundException);
  });
});
