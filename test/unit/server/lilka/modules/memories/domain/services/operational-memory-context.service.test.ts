import { describe, expect, it } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';

function fixture({ userEnabled = true, projectEnabled = true, conflict = false, readFailure = false } = {}) {
  const reads: any[] = [];
  const searches: any[] = [];
  const service = new MemoryContextService(
    {
      readInjection: async () => userEnabled,
      read: async (input: any, path: string) => {
        reads.push({ input, path });
        if (readFailure) throw new Error('database unavailable');
        return { id: input.scope.id, path, body: `Principal ${input.scope.id}`, revision: 3 };
      },
      search: async (input: any, options: any) => {
        searches.push({ input, options });
        return {
          records: [
            { id: 'principal', path: 'memory.md', body: 'Principal' },
            { id: 'secondary', path: 'architecture/decision.md', title: 'Decision', body: 'Use SQLite' },
          ],
          total: 2,
        };
      },
    } as any,
    { findOneBy: async () => ({ id: 'project', injectMemoryContext: projectEnabled }) } as any,
    { execute: async () => ({ id: 'local', activeAccountId: 'user' }) } as any,
    { principalConfiguration: async () => ({ pending: false, disabledAgents: [] }), migrate: async () => ({ conflicts: conflict ? 1 : 0 }) } as any,
  );
  return { service, reads, searches };
}

describe('native principal memory context', () => {
  it('reads only memory.md in each authorized scope and does no automatic search', async () => {
    const { service, reads, searches } = fixture();
    const result = await service.build({ userProfileId: 'user', projectId: 'project', query: 'architecture' });
    expect(reads.map(({ input, path }) => [input.scope.id, path])).toEqual([
      ['user', 'memory.md'],
      ['project', 'memory.md'],
    ]);
    expect(searches).toHaveLength(0);
    expect(result.userMemory?.profile).toMatchObject({ content: 'Principal user', version: 3 });
    expect(result.projectMemory?.entries).toEqual([]);
  });
  it('respects each scope toggle and refuses a different account principal', async () => {
    const { service, reads } = fixture({ userEnabled: false });
    const result = await service.build({ userProfileId: 'user', projectId: 'project' });
    expect(result.userMemory).toBeUndefined();
    expect(reads).toHaveLength(1);
    const other = fixture();
    await other.service.build({ userProfileId: 'other' });
    expect(other.reads).toHaveLength(0);
    const disabled = fixture({ projectEnabled: false });
    await disabled.service.build({ projectId: 'project' });
    expect(disabled.reads).toHaveLength(0);
  });
  it('surfaces migration conflicts instead of silently activating empty native memory', async () => {
    const { service, reads } = fixture({ conflict: true });
    const result = await service.build({ userProfileId: 'user' });
    expect(reads).toHaveLength(0);
    expect(result.warnings?.[0]?.reason).toContain('conflict');
    expect(result.userMemory).toBeUndefined();
  });
  it('reports failed reads and checks cancellation', async () => {
    const { service } = fixture({ readFailure: true });
    expect((await service.build({ userProfileId: 'user' })).warnings?.[0]?.reason).toBe('database unavailable');
    const controller = new AbortController();
    controller.abort();
    await expect(service.build({ userProfileId: 'user', abortSignal: controller.signal })).rejects.toThrow();
  });
});

it('omits oversized principals with a degradation signal and revalidates the active account after asynchronous reads', async () => {
  let account = 'user',
    body = 'x'.repeat(24001),
    switchAccount = false;
  const service = new MemoryContextService(
    {
      readInjection: async () => true,
      read: async () => {
        if (switchAccount) account = 'other';
        return { id: 'record', body, revision: 1 };
      },
    } as any,
    {} as any,
    { execute: async () => ({ activeAccountId: account }) } as any,
    { principalConfiguration: async () => ({ pending: false, disabledAgents: [] }), migrate: async () => ({ conflicts: 0 }) } as any,
  );
  const oversized = await service.build({ userProfileId: 'user' });
  expect(oversized.userMemory).toBeUndefined();
  expect(oversized.warnings?.[0]?.reason).toContain('budget');
  body = 'PRIVATE_OLD_ACCOUNT';
  switchAccount = true;
  const changed = await service.build({ userProfileId: 'user' });
  expect(changed.userMemory).toBeUndefined();
  expect(changed.warnings?.[0]?.reason).toContain('account changed');
  expect(JSON.stringify(changed)).not.toContain('PRIVATE_OLD_ACCOUNT');
});

it('suppresses principal injection with an inspectable warning until legacy per-agent choices are resolved', async () => {
  const service = new MemoryContextService(
    {
      readInjection: async () => true,
      read: async () => ({ id: 'memory', body: 'Private preference', revision: 1 }),
      search: async () => ({ records: [], total: 0 }),
    } as any,
    {} as any,
    { execute: async () => ({ id: 'user' }) } as any,
    {
      migrate: async () => ({ conflicts: 0 }),
      principalConfiguration: async () => ({ pending: true, disabledAgents: [{ id: 'agent', name: 'Opted-out agent' }] }),
    } as any,
  );
  const result = await service.build({ userProfileId: 'user' });
  expect(result.userMemory).toBeUndefined();
  expect(result.warnings?.[0]?.reason).toContain('explicit scope injection choice');
  expect((await service.build({ userProfileId: 'user', retrieval: true, query: 'Preference' })).warnings).toBeUndefined();
});
