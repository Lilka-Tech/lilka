import { describe, expect, it } from 'bun:test';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { NativeMemoryTargetSchema, NativeMemoryWriteSchema } from '@/server/lilka/memories/inbound/dtos/memory.dto';
import { MemoryRouter } from '@/server/lilka/memories/inbound/routers/memory.router';

const accountA = '11111111-1111-4111-8111-111111111111';
const accountB = '22222222-2222-4222-8222-222222222222';
const projectId = '33333333-3333-4333-8333-333333333333';
function fixture() {
  const settings = { id: accountB, activeAccountId: accountA };
  const scopedCalls: string[] = [];
  const toggles = new Map<string, boolean>();
  const contextBuilder = { execute: async () => ({}) };
  const migration = { migrate: async () => ({ conflicts: 0 }), principalConfiguration: async () => ({ pending: false, disabledAgents: [] }) };
  const project = { id: projectId, injectMemoryContext: true, harnessSharingEnabled: false };
  const router = new MemoryRouter(
    {
      write: async (input: any) => {
        scopedCalls.push(input.scope.id);
        return {};
      },
      list: async (input: any) => {
        scopedCalls.push(input.scope.id);
        return { records: [], total: 0 };
      },
      readInjection: async (input: any) => toggles.get(input.scope.id) ?? true,
      setInjection: async (input: any, enabled: boolean) => {
        toggles.set(input.scope.id, enabled);
        return enabled;
      },
    } as any,
    {} as any,
    contextBuilder as any,
    { execute: async () => settings } as any,
    {
      findOne: async ({ where }: any) => (where.id === projectId ? project : null),
      update: async (_id: string, data: any) => Object.assign(project, data),
    } as any,
    migration as any,
  );
  return { router, settings, scopedCalls, project, migration, contextBuilder };
}

describe('native memory desktop API', () => {
  it('requires optimistic revisions and does not accept a caller account as authority', () => {
    expect(NativeMemoryWriteSchema.safeParse({ scopeType: 'user', path: 'memory.md', body: 'test' }).success).toBe(false);
    expect(NativeMemoryTargetSchema.parse({ scopeType: 'user', accountId: accountB })).toEqual({ scopeType: 'user' });
  });
  it('resolves private memory against the current account and keeps toggles independent across account switches', async () => {
    const { router, settings, scopedCalls } = fixture();
    const target = { scopeType: MemoryStoreScopeType.USER };
    await router.listMemories(target);
    await router.updatePrincipalInjection({ ...target, enabled: false });
    expect(await router.queryPrincipalInjection(target)).toMatchObject({ enabled: false });
    settings.activeAccountId = accountB;
    await router.listMemories(target);
    expect(await router.queryPrincipalInjection(target)).toMatchObject({ enabled: true });
    expect(scopedCalls).toEqual([accountA, accountB]);
    settings.activeAccountId = accountA;
    expect(await router.queryPrincipalInjection(target)).toMatchObject({ enabled: false });
  });
  it('shares project memory independently of account and keeps its toggle on the project', async () => {
    const { router, settings, scopedCalls, project } = fixture();
    const target = { scopeType: MemoryStoreScopeType.PROJECT, projectId };
    await router.listMemories(target);
    settings.activeAccountId = accountB;
    await router.listMemories(target);
    await router.updatePrincipalInjection({ ...target, enabled: false });
    expect(scopedCalls).toEqual([projectId, projectId]);
    expect(project.injectMemoryContext).toBe(false);
    await expect(router.listMemories({ scopeType: MemoryStoreScopeType.PROJECT })).rejects.toThrow('active project');
  });
  it('rejects a delayed draft after switching accounts, including a switch during awaited migration', async () => {
    const { router, settings, scopedCalls, migration } = fixture();
    const draft = {
      scopeType: MemoryStoreScopeType.USER,
      path: 'memory.md',
      body: 'Private account A draft',
      expectedRevision: 0,
      expectedPrincipal: accountA,
    };
    settings.activeAccountId = accountB;
    await expect(router.writeMemory(draft)).rejects.toThrow('Active memory account changed');
    expect(scopedCalls).toEqual([]);
    settings.activeAccountId = accountA;
    migration.migrate = async () => {
      settings.activeAccountId = accountB;
      return { conflicts: 0 };
    };
    await expect(router.writeMemory(draft)).rejects.toThrow('during this request');
    expect(scopedCalls).toEqual([]);
  });
  it('rejects principal context previews from a different account or one switched during assembly', async () => {
    const { router, settings, contextBuilder } = fixture();
    settings.activeAccountId = accountB;
    await expect(router.buildMemoryContext({ expectedPrincipal: accountA })).rejects.toThrow('refresh the context preview');
    settings.activeAccountId = accountA;
    contextBuilder.execute = async () => {
      settings.activeAccountId = accountB;
      return {};
    };
    await expect(router.buildMemoryContext({ expectedPrincipal: accountA })).rejects.toThrow('during the context preview');
  });
  it('returns structured warnings even when there is no rendered context', async () => {
    const { router, contextBuilder } = fixture();
    const warning = { scopeType: 'user', scopeId: accountA, reason: 'Store read unavailable', code: 'unavailable', recovery: 'memory-settings' };
    contextBuilder.execute = async () => ({ warnings: [warning] });
    expect(await router.buildMemoryContext({ expectedPrincipal: accountA })).toEqual({ context: '', warnings: [warning] });
  });
});
