import { describe, expect, test } from 'bun:test';
import { CloneLocalProjectUseCase } from '@/server/lilka/projects/domain/use-cases/clone-local-project.use-case';
function fixture(ownerId: string | null = null, remoteId: string | null = null) {
  const original = { id: 'original', name: 'Legacy', ownerId, remoteId, localFolderPath: '/private/work' };
  const snapshot = { meta: { name: 'Legacy', visibility: 'public', remoteVersion: 8, gitOrigins: ['remote'] }, triggers: [{ isActive: true, folderPath: '/private/watch' }], harness: { guides: [{ sourceType: 'workspace-file', sourcePath: '/private/file', content: 'portable guide' }, { sourceType: 'workspace-file', sourcePath: 'agents.md', content: '' }], hooks: [{ ref: 'hook:one' }] } };
  const created: any[] = [];
  let fail = false;
  const repo = { findById: async () => original, create: async (data: any) => { const next = { ...data, id: 'new' }; created.push(next); return next; } };
  const apply = { execute: async (id: string, data: any) => { if (fail) throw new Error('invalid reference'); return { ...created[0], snapshot: data }; } };
  const uow = { run: async (ctx: any, fn: any) => { try { return await fn(ctx); } catch (e) { created.length = 0; throw e; } } };
  const service = new CloneLocalProjectUseCase(repo as never, { execute: async () => snapshot } as never, apply as never, uow);
  return { service, original, created, fail: () => { fail = true; } };
}
describe('authorized local portable project copy', () => {
  test('requires actor and refuses foreign or unclaimed remote authority', async () => {
    await expect(fixture().service.execute('original', null)).rejects.toThrow('AUTHENTICATION_REQUIRED');
    await expect(fixture('other').service.execute('original', 'me')).rejects.toThrow('PROJECT_CLONE_NOT_AUTHORIZED');
    await expect(fixture(null, 'remote').service.execute('original', 'me')).rejects.toThrow('PROJECT_CLONE_NOT_AUTHORIZED');
  });
  test('copies legacy local and own project privately without original authority or paths', async () => {
    for (const owner of [null, 'me']) {
      const f = fixture(owner);
      const result: any = await f.service.execute('original', 'me');
      expect(result.ownerId).toBe('me'); expect(result.id).toBe('new'); expect(result.localFolderPath).toBeNull();
      expect(result.snapshot.meta.gitOrigins).toEqual([]); expect(result.snapshot.meta.visibility).toBe('private');
      expect(result.snapshot.triggers[0]).toEqual({ isActive: false, folderPath: null });
      expect(result.snapshot.harness.guides).toHaveLength(1);
      expect(result.snapshot.harness.guides[0]).toEqual({ sourceType: 'managed', sourcePath: null, content: 'portable guide' });
      expect(f.original).toMatchObject({ id: 'original', ownerId: owner, localFolderPath: '/private/work' });
    }
  });
  test('transaction failure rolls back the new project', async () => { const f = fixture(); f.fail(); await expect(f.service.execute('original', 'me')).rejects.toThrow('invalid reference'); expect(f.created).toEqual([]); });
});
