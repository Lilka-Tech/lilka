import { describe, expect, it } from 'bun:test';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SaveRemoteProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/save-remote-projects.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createProject(overrides: Partial<ProjectEntity>): ProjectEntity {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    id: crypto.randomUUID(),
    name: 'Local project',
    emoji: null,
    description: null,
    linkedAgentIds: [],
    linkedAgencyIds: [],
    visibility: ProjectVisibility.PRIVATE,
    ownerId: null,
    inviteCode: null,
    remoteId: null,
    remoteVersion: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as ProjectEntity;
}

function createRepository(initialProjects: ProjectEntity[] = []) {
  const projects = new Map(initialProjects.map((project) => [project.id, project]));

  return {
    created: [] as Partial<ProjectEntity>[],
    updated: [] as Array<{ id: string; data: Partial<ProjectEntity> }>,
    async findAll() {
      return Array.from(projects.values());
    },
    async create(data: Partial<ProjectEntity>) {
      this.created.push(data);
      const project = createProject({ id: crypto.randomUUID(), ...data });
      projects.set(project.id, project);
      return project;
    },
    async update(id: string, data: Partial<ProjectEntity>) {
      this.updated.push({ id, data });
      const existing = projects.get(id);
      if (existing) projects.set(id, { ...existing, ...data });
    },
  };
}

describe('SaveRemoteProjectsUseCase', () => {
  it('creates local projects for remote projects that are not cached yet', async () => {
    const repo = createRepository();
    const useCase = new SaveRemoteProjectsUseCase(createPinoLoggerMock() as any, repo as any);

    const projects = await useCase.execute([
      {
        id: 'remote-project-id',
        name: 'Remote project',
        emoji: 'R',
        description: 'Remote description',
        visibility: ProjectVisibility.SHARED,
        ownerId: 'owner-id',
        inviteCode: 'invite-code',
        version: 3,
      },
    ]);

    expect(repo.created).toEqual([
      {
        name: 'Remote project',
        emoji: 'R',
        description: 'Remote description',
        visibility: ProjectVisibility.SHARED,
        ownerId: 'owner-id',
        remoteVersion: 3,
        inviteCode: 'invite-code',
        remoteId: 'remote-project-id',
      },
    ]);
    expect(repo.updated).toEqual([]);
    expect(projects).toHaveLength(1);
  });

  it('updates cached projects by remote id without replacing invite metadata', async () => {
    const local = createProject({
      id: 'local-project-id',
      remoteId: 'remote-project-id',
      inviteCode: 'local-invite-code',
      remoteVersion: 1,
    });
    const repo = createRepository([local]);
    const useCase = new SaveRemoteProjectsUseCase(createPinoLoggerMock() as any, repo as any);

    const projects = await useCase.execute([
      {
        id: 'remote-project-id',
        name: 'Updated remote project',
        emoji: null,
        description: null,
        visibility: ProjectVisibility.PRIVATE,
        ownerId: 'owner-id',
        inviteCode: 'remote-invite-code',
        version: 4,
      },
    ]);

    expect(repo.created).toEqual([]);
    expect(repo.updated).toEqual([
      {
        id: 'local-project-id',
        data: {
          name: 'Updated remote project',
          emoji: null,
          description: null,
          visibility: ProjectVisibility.PRIVATE,
          ownerId: 'owner-id',
          remoteVersion: 4,
        },
      },
    ]);
    expect(projects[0]?.inviteCode).toBe('local-invite-code');
  });
});
