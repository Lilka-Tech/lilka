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
  it('repairs imported legacy checkpoints without replacing their source identity with the destination UUID', async () => {
    const sourceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const localId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const repository = createMappingRepository([{ projectId: 'project-1', entityType: 'task', harnessRef: `tool:${sourceId}`, localId }]);
    const service = new HarnessRefResolverService(repository as any);
    expect(await service.legacyEventAliases('project-1')).toEqual({ [`task:${localId}`]: `task:${sourceId}` });
    expect(await service.getOrCreateHarnessRef('project-1', 'task', localId)).toBe(`task:${sourceId}`);
    expect(await service.resolveMappedLocalId('project-1', `task:${sourceId}`)).toBe(localId);
  });

  it('maps both source and local legacy checkpoint UUIDs directly to an existing portable identity', async () => {
    const sourceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const localId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const repository = createMappingRepository([
      { projectId: 'project-1', entityType: 'trace', harnessRef: `tool:${sourceId}`, localId },
      { projectId: 'project-1', entityType: 'trace', harnessRef: 'trace:main', localId },
    ]);
    const service = new HarnessRefResolverService(repository as any);
    expect(await service.getOrCreateHarnessRef('project-1', 'trace', localId)).toBe('trace:main');
    expect(repository.upsertCalls).toEqual([]);
    expect(await service.legacyEventAliases('project-1')).toEqual({ [`trace:${localId}`]: 'trace:main', [`trace:${sourceId}`]: 'trace:main' });
  });

  it('repairs the legacy checkpoint tool namespace without exporting a cross-type alias', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const repository = createMappingRepository([{ projectId: 'project-1', entityType: 'task', harnessRef: `tool:${id}`, localId: id }]);
    const service = new HarnessRefResolverService(repository as any);
    expect(await service.legacyEventAliases('project-1')).toEqual({});
    expect(await service.getOrCreateHarnessRef('project-1', 'task', id)).toBe(`task:${id}`);
    expect(await service.getOrCreateHarnessRef('project-1', 'task', id)).toBe(`task:${id}`);
    expect(await service.legacyEventAliases('project-1')).toEqual({});
  });

  it('prefers an existing typed mapping over a retained legacy checkpoint mapping', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const repository = createMappingRepository([
      { projectId: 'project-1', entityType: 'task', harnessRef: `tool:${id}`, localId: id },
      { projectId: 'project-1', entityType: 'task', harnessRef: `task:${id}`, localId: id },
    ]);
    const service = new HarnessRefResolverService(repository as any);
    expect(await service.getOrCreateHarnessRef('project-1', 'task', id)).toBe(`task:${id}`);
    expect(repository.upsertCalls).toEqual([]);
    expect(await service.legacyEventAliases('project-1')).toEqual({});
  });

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
