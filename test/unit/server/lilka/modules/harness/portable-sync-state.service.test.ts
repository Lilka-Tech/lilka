import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(hasDotAgentsRoot: boolean, filesystemResources: object[] | Error = []) {
  const root = await mkdtemp(join(tmpdir(), 'portable-sync-quality-'));
  roots.push(root);
  if (hasDotAgentsRoot) await writeFile(join(root, 'AGENTS.md'), '# Test project\n');
  const service = new PortableSyncStateService(
    { resolveForProject: async () => ({ root, mode: 'workspace', migrationState: hasDotAgentsRoot ? 'migrated' : 'not-required' }) } as never,
    {
      inspect: async () => {
        if (filesystemResources instanceof Error) throw filesystemResources;
        return filesystemResources;
      },
    } as never,
  );
  return { root, service };
}

test('portable sync without .agents markers preserves disabled status and reports no pending changes', async () => {
  const { root, service } = await fixture(false);
  expect(await service.inspect({ localFolderPath: root }, false)).toEqual({
    enabled: false,
    mode: 'workspace',
    root,
    migrationState: 'not-required',
    lastReconciledAt: null,
    pendingLocalChanges: 0,
    pendingFilesystemChanges: 0,
    conflicts: 0,
    error: null,
  });
});

test('portable sync compares .agents filesystem resources directly without lilka.json', async () => {
  const { root, service } = await fixture(true, [
    { kind: 'agent', id: 'a', digest: 'changed' },
    { kind: 'skill', id: 'B', digest: 'new' },
  ]);
  service.recordSynced('proj-1', '2026-09-19T10:00:00.000Z');
  const state = await service.inspect({ id: 'proj-1', localFolderPath: root }, true, [
    { kind: 'agent', id: 'a', digest: 'old' },
    { kind: 'skill', id: 'D', digest: 'new' },
  ]);
  expect(state.pendingFilesystemChanges).toBe(2);
  expect(state.pendingLocalChanges).toBe(2);
  expect(state.conflicts).toBe(0);
  expect(state.lastReconciledAt).toBe('2026-09-19T10:00:00.000Z');
  expect(state.error).toBeNull();
});

test('portable sync marks invalid .agents documents as incomplete and surfaces the error', async () => {
  const { root, service } = await fixture(true, new Error('invalid agent.md frontmatter'));
  const state = await service.inspect({ localFolderPath: root }, true);
  expect(state.migrationState).toBe('incomplete');
  expect(state.conflicts).toBe(1);
  expect(state.error).toBe('invalid agent.md frontmatter');
  expect(state.lastReconciledAt).toBeNull();
});
