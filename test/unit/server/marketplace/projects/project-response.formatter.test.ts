import { describe, expect, it } from 'bun:test';
import type { ProjectEntity } from '@server/api/projects/domain/entities/project.entity';
import { toMutationSuccessOutput, toProjectListOutput, toProjectOutput } from '@server/api/projects/inbound/formatters/project-response.formatter';

function project(overrides: Partial<ProjectEntity> = {}): ProjectEntity {
  return {
    id: 'project-id',
    name: 'Project',
    emoji: 'P',
    description: 'Shared project',
    visibility: 'shared',
    ownerId: 'owner-id',
    inviteCode: 'invite-code',
    snapshot: { tasks: [] },
    version: 3,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  } as ProjectEntity;
}

describe('project response formatters', () => {
  it('formats project date fields as strings', () => {
    expect(toProjectOutput(project())).toEqual({
      id: 'project-id',
      name: 'Project',
      emoji: 'P',
      description: 'Shared project',
      visibility: 'shared',
      ownerId: 'owner-id',
      inviteCode: 'invite-code',
      snapshot: { tasks: [] },
      version: 3,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
  });

  it('formats project lists and mutation success responses', () => {
    expect(toProjectListOutput([project({ id: 'one' }), project({ id: 'two' })])).toMatchObject([{ id: 'one' }, { id: 'two' }]);
    expect(toMutationSuccessOutput()).toEqual({ success: true });
  });
});
