import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { DownloadProjectCapabilityUseCase } from '@/server/api/project-capabilities/domain/use-cases/download-project-capability.use-case';
import { ProjectCapabilityKind } from '@/server/shared/enums/project/project-capability-kind.enum';
import { ProjectMemberRole } from '@/server/shared/enums/project/project-member-role.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';

describe('DownloadProjectCapabilityUseCase', () => {
  it('returns capability manifest for project members', async () => {
    const useCase = new DownloadProjectCapabilityUseCase(
      { info: () => {} } as never,
      {
        findProjectById: async () => ({ id: 'project-1', visibility: ProjectVisibility.SHARED }),
        assertMember: async () => ({ role: ProjectMemberRole.EDITOR }),
        getOrCreatePolicy: async () => ({ defaultAllowMemberDownload: true, redactSecretsOnShare: true }),
        findCapabilityById: async () => ({
          id: 'cap-1',
          projectId: 'project-1',
          kind: ProjectCapabilityKind.SKILL,
          currentVersionId: 'ver-1',
        }),
        findVersionById: async () => ({
          id: 'ver-1',
          version: 2,
          payload: { files: [{ path: 'SKILL.md', content: '# Skill' }] },
        }),
        findVersionsByCapabilityId: async () => [],
      } as never,
    );

    const result = await useCase.execute('user-1', {
      projectId: 'project-1',
      capabilityId: 'cap-1',
    });

    expect(result.capabilityId).toBe('cap-1');
    expect(result.version).toBe(2);
    expect(result.kind).toBe(ProjectCapabilityKind.SKILL);
    expect(result.manifest).toEqual({ files: [{ path: 'SKILL.md', content: '# Skill' }] });
  });

  it('blocks non-owner members when defaultAllowMemberDownload is false', async () => {
    const useCase = new DownloadProjectCapabilityUseCase(
      { info: () => {} } as never,
      {
        findProjectById: async () => ({ id: 'project-1', visibility: ProjectVisibility.SHARED }),
        assertMember: async () => ({ role: ProjectMemberRole.EDITOR }),
        getOrCreatePolicy: async () => ({ defaultAllowMemberDownload: false, redactSecretsOnShare: true }),
        findCapabilityById: async () => null,
        findVersionById: async () => null,
        findVersionsByCapabilityId: async () => [],
      } as never,
    );

    await expect(
      useCase.execute('user-1', {
        projectId: 'project-1',
        capabilityId: 'cap-1',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
