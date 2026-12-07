import { describe, expect, it } from 'bun:test';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import { buildHarnessRef } from '@/server/shared/helpers/harness-ref.helper';

function createMappingRepository(
  initial: Array<{
    projectId: string;
    entityType: 'agent' | 'agency' | 'conversation' | 'memory' | 'message' | 'task' | 'trace';
    harnessRef: string;
    localId: string | null;
    remoteRef?: string | null;
  }> = [],
) {
  const mappings = [...initial];

  return {
    upsertCalls: [] as Array<Record<string, unknown>>,
    async findByProjectId(projectId: string) {
      return mappings.filter((mapping) => mapping.projectId === projectId);
    },
    async findByHarnessRef(projectId: string, harnessRef: string) {
      return mappings.find((mapping) => mapping.projectId === projectId && mapping.harnessRef === harnessRef) ?? null;
    },
    async findByLocalId(projectId: string, entityType: string, localId: string) {
      return mappings.find((mapping) => mapping.projectId === projectId && mapping.entityType === entityType && mapping.localId === localId) ?? null;
    },
    async upsert(input: {
      projectId: string;
      entityType: 'agent' | 'agency' | 'conversation' | 'memory' | 'message' | 'task' | 'trace';
      harnessRef: string;
      localId?: string | null;
      remoteRef?: string | null;
    }) {
      this.upsertCalls.push(input);
      const existing = mappings.find(
        (mapping) => mapping.projectId === input.projectId && (mapping.harnessRef === input.harnessRef || mapping.localId === input.localId),
      );
      if (existing) {
        Object.assign(existing, input);
        return existing;
      }
      const created = { ...input, localId: input.localId ?? null };
      mappings.push(created);
      return created;
    },
    async deleteByProjectId(projectId: string) {
      const kept = mappings.filter((mapping) => mapping.projectId !== projectId);
      mappings.length = 0;
      mappings.push(...kept);
    },
  };
}

describe('HarnessRefResolverService', () => {
  it('returns an existing harness ref for a mapped local entity', async () => {
    const repository = createMappingRepository([
      {
        projectId: 'project-1',
        entityType: 'agent',
        harnessRef: 'agent:stable-agent-id',
        localId: 'local-agent-id',
      },
    ]);
    const service = new HarnessRefResolverService(repository as any);

    const ref = await service.getOrCreateHarnessRef('project-1', 'agent', 'local-agent-id');

    expect(ref).toBe('agent:stable-agent-id');
    expect(repository.upsertCalls).toEqual([]);
  });

  it('creates and persists a harness ref when no mapping exists', async () => {
    const repository = createMappingRepository();
    const service = new HarnessRefResolverService(repository as any);

    const ref = await service.getOrCreateHarnessRef('project-1', 'conversation', 'conversation-local');

    expect(ref).toBe(buildHarnessRef('conversation', 'conversation-local'));
    expect(repository.upsertCalls).toEqual([
      {
        projectId: 'project-1',
        entityType: 'conversation',
        harnessRef: buildHarnessRef('conversation', 'conversation-local'),
        localId: 'conversation-local',
      },
    ]);
  });

  it('resolves local ids from stored mappings before falling back to parsed refs', async () => {
    const repository = createMappingRepository([
      {
        projectId: 'project-1',
        entityType: 'memory',
        harnessRef: 'memory:remote-memory',
        localId: 'local-memory-id',
      },
    ]);
    const service = new HarnessRefResolverService(repository as any);

    await expect(service.resolveLocalId('project-1', 'memory:remote-memory')).resolves.toBe('local-memory-id');
    await expect(service.resolveLocalId('project-1', 'agent:agent-from-other-machine')).resolves.toBe('agent-from-other-machine');
  });

  it('registers mappings with remote refs', async () => {
    const repository = createMappingRepository();
    const service = new HarnessRefResolverService(repository as any);

    await service.registerMapping({
      projectId: 'project-1',
      entityType: 'agency',
      harnessRef: 'agency:remote-agency',
      localId: 'local-agency',
      remoteRef: 'agency:remote-agency',
    });

    expect(repository.upsertCalls).toEqual([
      {
        projectId: 'project-1',
        entityType: 'agency',
        harnessRef: 'agency:remote-agency',
        localId: 'local-agency',
        remoteRef: 'agency:remote-agency',
      },
    ]);
  });
});
