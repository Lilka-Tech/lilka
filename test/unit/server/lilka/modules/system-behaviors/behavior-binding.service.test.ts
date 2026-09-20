import { describe, expect, it } from 'bun:test';
import { BehaviorBindingService } from '@/server/lilka/system-behaviors/application/services/behavior-binding.service';

function repo<T extends { id: string }>(rows: T[]) {
  return {
    findOne: async ({ where }: { where: Record<string, unknown> }) =>
      rows.find((row) => Object.entries(where).every(([key, value]) => (row as Record<string, unknown>)[key] === value)) ?? null,
    find: async ({ where }: { where: Record<string, unknown> }) =>
      rows.filter((row) =>
        Object.entries(where).every(([key, value]) => {
          if (value && typeof value === 'object' && '_type' in (value as object)) return (row as Record<string, unknown>)[key] != null; // Not(IsNull())
          return (row as Record<string, unknown>)[key] === value;
        }),
      ),
  } as never;
}

describe('BehaviorBindingService', () => {
  it('resolves owned agency/agent/trigger by (projectId, behaviorKey) marker', async () => {
    const service = new BehaviorBindingService(
      repo([{ id: 'agent-1', behaviorKey: 'memory-extraction', scopeProjectId: 'p1' }]),
      repo([{ id: 'agency-1', behaviorKey: 'memory-extraction', projectId: 'p1' }]),
      repo([{ id: 'trigger-1', behaviorKey: 'memory-extraction', projectId: 'p1' }]),
    );
    const binding = await service.resolve('memory-extraction', 'p1');
    expect(binding).toEqual({ agentId: 'agent-1', agencyId: 'agency-1', triggerId: 'trigger-1' });
  });

  it('returns nulls when no marked resources exist', async () => {
    const service = new BehaviorBindingService(repo([]), repo([]), repo([]));
    expect(await service.resolve('chronicle', 'p1')).toEqual({ agentId: null, agencyId: null, triggerId: null });
  });

  it('reports the behavior owning an agency by marker', async () => {
    const service = new BehaviorBindingService(repo([]), repo([{ id: 'agency-9', behaviorKey: 'chronicle', projectId: 'p1' }]), repo([]));
    expect(await service.behaviorForAgency('agency-9')).toBe('chronicle');
    expect(await service.behaviorForAgency('missing')).toBeNull();
  });
});
