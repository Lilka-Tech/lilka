import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(manifest?: object | Error, filesystemResources: object[] = []) {
  const root = await mkdtemp(join(tmpdir(), 'portable-sync-quality-'));
  roots.push(root);
  if (manifest) await writeFile(join(root, 'lilka.json'), '{}');
  const service = new PortableSyncStateService(
    { resolveForProject: async () => ({ root, mode: 'workspace', migrationState: 'not-required' }) } as never,
    {
      read: async () => {
        if (manifest instanceof Error) throw manifest;
        return manifest;
      },
    } as never,
    { inspect: async () => filesystemResources } as never,
  );
  return { root, service };
}

test('portable sync without a manifest preserves disabled status and reports no pending changes', async () => {
  const { root, service } = await fixture();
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

test('portable sync counts changed, added and deleted resources without case-sensitive UUID duplication', async () => {
  const manifest = {
    resources: [
      { kind: 'agent', id: 'A', digest: 'old' },
      { kind: 'agency', id: 'C', digest: 'gone' },
    ],
    migration: { incomplete: false },
    checkpoint: { reconciledAt: '2026-09-19T10:00:00.000Z' },
    extensions: { 'lilka:configuration-conflicts': ['conflict-a', 'conflict-b'] },
  };
  const { root, service } = await fixture(manifest, [
    { kind: 'agent', id: 'a', digest: 'changed' },
    { kind: 'skill', id: 'B', digest: 'new' },
  ]);
  const state = await service.inspect({ localFolderPath: root }, true, [
    { kind: 'agent', id: 'a', digest: 'old' },
    { kind: 'skill', id: 'D', digest: 'new' },
  ]);
  expect(state.pendingFilesystemChanges).toBe(3);
  expect(state.pendingLocalChanges).toBe(2);
  expect(state.conflicts).toBe(2);
  expect(state.lastReconciledAt).toBe('2026-09-19T10:00:00.000Z');
  expect(state.error).toBeNull();
});

test('portable sync marks invalid manifests as incomplete and exposes the conflict instead of a clean state', async () => {
  const { root, service } = await fixture(new Error('manifest corrupted'));
  const state = await service.inspect({ localFolderPath: root }, true);
  expect(state.migrationState).toBe('incomplete');
  expect(state.conflicts).toBe(1);
  expect(state.error).toBe('manifest corrupted');
  expect(state.lastReconciledAt).toBeNull();
});

test('retired guide and instruction manifest entries do not create pending sync changes', async () => {
  const { root, service } = await fixture({
    resources: [
      { kind: 'guide', id: 'legacy', digest: 'old' },
      { kind: 'instructions', id: 'project-instructions', digest: 'old' },
    ],
    migration: { incomplete: false },
    checkpoint: { reconciledAt: null },
    extensions: {},
  });
  const state = await service.inspect({ localFolderPath: root }, true);
  expect(state.pendingFilesystemChanges).toBe(0);
  expect(state.pendingLocalChanges).toBe(0);
  expect(state.error).toBeNull();
});
