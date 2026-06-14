import { describe, expect, it } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { UpdateProjectPolicyUseCase } from '@server/api/project-capabilities/domain/use-cases/update-project-policy.use-case';

const logger = {
  info: () => undefined,
} as any;

describe('UpdateProjectPolicyUseCase', () => {
  it('merges policy updates while keeping default download disabled', async () => {
    const updates: any[] = [];
    const repository = {
      findProjectById: async () => ({ id: 'project-1', visibility: 'shared' }),
      assertMinRole: async () => ({ role: 'owner' }),
      getOrCreatePolicy: async () => ({
        projectId: 'project-1',
        defaultAllowMemberDownload: false,
        redactSecretsOnShare: true,
      }),
      updatePolicy: async (_projectId: string, patch: any) => {
        updates.push(patch);
        return {
          projectId: 'project-1',
          defaultAllowMemberDownload: patch.defaultAllowMemberDownload,
          redactSecretsOnShare: patch.redactSecretsOnShare,
        };
      },
    } as any;
    const useCase = new UpdateProjectPolicyUseCase(logger, repository);

    const policy = await useCase.execute('owner-1', {
      projectId: 'project-1',
      policy: { redactSecretsOnShare: false },
    });

    expect(policy.defaultAllowMemberDownload).toBe(false);
    expect(policy.redactSecretsOnShare).toBe(false);
    expect(updates[0]).toEqual({
      defaultAllowMemberDownload: false,
      redactSecretsOnShare: false,
    });
  });

  it('requires owner role to update project policy', async () => {
    const repository = {
      findProjectById: async () => ({ id: 'project-1', visibility: 'shared' }),
      assertMinRole: async () => {
        throw new ForbiddenException('Requires owner role or higher');
      },
      getOrCreatePolicy: async () => ({ defaultAllowMemberDownload: false, redactSecretsOnShare: true }),
      updatePolicy: async () => {
        throw new Error('should not update');
      },
    } as any;
    const useCase = new UpdateProjectPolicyUseCase(logger, repository);

    await expect(
      useCase.execute('editor-1', {
        projectId: 'project-1',
        policy: { defaultAllowMemberDownload: true },
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
