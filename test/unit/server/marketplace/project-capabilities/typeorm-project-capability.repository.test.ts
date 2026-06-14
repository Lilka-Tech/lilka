import { describe, expect, it, mock } from 'bun:test';
import { TypeOrmProjectCapabilityRepository } from '@server/api/project-capabilities/outbound/adapters/typeorm-project-capability.repository';
import { ProjectCapabilityKind } from '@/server/shared/enums/project/project-capability-kind.enum';

describe('TypeOrmProjectCapabilityRepository', () => {
  it('allocates the next available slug when the base slug is taken', async () => {
    const savedCapabilities: any[] = [];
    const savedVersions: any[] = [];

    const capabilityRepository = {
      findOne: mock(async ({ where }: { where: Record<string, string> }) => {
        if ('slug' in where) {
          return savedCapabilities.find((capability) => capability.projectId === where.projectId && capability.slug === where.slug) ?? null;
        }
        if ('name' in where && 'kind' in where) {
          return (
            savedCapabilities.find(
              (capability) => capability.projectId === where.projectId && capability.name === where.name && capability.kind === where.kind,
            ) ?? null
          );
        }
        return null;
      }),
      create: mock((data: any) => data),
      save: mock(async (data: any) => {
        if (data.id) {
          const index = savedCapabilities.findIndex((capability) => capability.id === data.id);
          savedCapabilities[index] = { ...savedCapabilities[index], ...data };
          return savedCapabilities[index];
        }
        const saved = { id: `capability-${savedCapabilities.length + 1}`, ...data };
        savedCapabilities.push(saved);
        return saved;
      }),
    };

    const versionRepository = {
      findOne: mock(async ({ where, order }: { where?: { capabilityId?: string }; order?: { version: 'DESC' } }) => {
        if (!where?.capabilityId || order?.version !== 'DESC') return null;
        const versions = savedVersions.filter((version) => version.capabilityId === where.capabilityId).sort((left, right) => right.version - left.version);
        return versions[0] ?? null;
      }),
      create: mock((data: any) => data),
      save: mock(async (data: any) => {
        const saved = { id: `version-${savedVersions.length + 1}`, ...data };
        savedVersions.push(saved);
        return saved;
      }),
    };

    const transaction = mock(async (callback: (manager: any) => Promise<unknown>) => {
      const manager = {
        getRepository: mock((entity: { name: string }) => (entity.name === 'ProjectCapabilityEntity' ? capabilityRepository : versionRepository)),
      };
      return callback(manager);
    });

    const repository = new TypeOrmProjectCapabilityRepository(
      { findOne: mock(async () => ({ id: 'project-1', visibility: 'shared' })) } as any,
      {} as any,
      {} as any,
      { manager: { transaction } } as any,
      {} as any,
      {} as any,
      {} as any,
    );

    savedCapabilities.push({
      id: 'existing',
      projectId: 'project-1',
      slug: 'my-skill',
      name: 'Reserved Skill',
      kind: ProjectCapabilityKind.SKILL,
    });

    const first = await repository.publishWithAutoSlug('editor-1', {
      projectId: 'project-1',
      kind: ProjectCapabilityKind.SKILL,
      name: 'My Skill',
      payload: { files: [{ path: 'SKILL.md', content: 'hello' }], scripts: [] },
    });

    const second = await repository.publishWithAutoSlug('editor-1', {
      projectId: 'project-1',
      kind: ProjectCapabilityKind.SKILL,
      name: 'My Skill',
      payload: { files: [{ path: 'SKILL.md', content: 'different' }], scripts: [] },
    });

    expect(first.capability.slug).toBe('my-skill-2');
    expect(second.capability.slug).toBe('my-skill-2');
    expect(second.version.version).toBe(2);
  });

  it('creates policy defaults with download disabled and secret redaction enabled', async () => {
    const createdPolicies: any[] = [];
    const policyRepo = {
      findOne: mock(async () => null),
      create: mock((data: any) => data),
      save: mock(async (data: any) => {
        const saved = { id: 'policy-1', ...data };
        createdPolicies.push(saved);
        return saved;
      }),
    };

    const repository = new TypeOrmProjectCapabilityRepository({} as any, {} as any, policyRepo as any, {} as any, {} as any, {} as any, {} as any);

    const policy = await repository.getOrCreatePolicy('project-1');

    expect(policy.defaultAllowMemberDownload).toBe(false);
    expect(policy.redactSecretsOnShare).toBe(true);
    expect(createdPolicies[0]).toMatchObject({
      projectId: 'project-1',
      defaultAllowMemberDownload: false,
      redactSecretsOnShare: true,
    });
  });
});
