import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { memoryResultObject } from '@/server/lilka/memories/domain/services/memory-result';
import { nativeMemoryFixture } from '../../../shared/native-memory-fixture';

for (const initialized of [false, true]) {
  test(`native memory sharing with ${initialized ? 'existing' : 'fresh'} receiver preserves updates, deletion and conflicts`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-memory-sharing-'));
    const workspace = join(root, 'workspace');
    await mkdir(workspace);
    const a = await nativeMemoryFixture(join(root, 'a.sqlite'));
    const b = await nativeMemoryFixture(join(root, 'b.sqlite'));
    const target = () => {
      const id = randomUUID();
      return {
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.PROJECT, id },
        project: { id, localFolderPath: workspace, harnessSharingEnabled: true },
      };
    };
    const ta = target(),
      tb = target();
    try {
      if (initialized) await b.store.write(tb, { path: 'notes/from-b.md', body: 'B_STARTED_INDEPENDENTLY', expectedRevision: 0 });
      await a.store.write(ta, { path: 'notes/sharing.md', body: 'ORIGINAL', expectedRevision: 0 });
      await a.gateway.exportProjectMemory(ta);
      await b.gateway.importProjectMemory(tb);
      const original = await b.store.read(tb, 'notes/sharing.md');
      expect(original?.body).toBe('ORIGINAL');
      await b.store.write(tb, { path: 'notes/sharing.md', body: 'UPDATED', expectedRevision: original!.revision });
      await b.gateway.exportProjectMemory(tb);
      await a.gateway.importProjectMemory(ta);
      expect((await a.store.read(ta, 'notes/sharing.md'))?.body).toBe('UPDATED');
      if (initialized) expect((await a.store.read(ta, 'notes/from-b.md'))?.body).toBe('B_STARTED_INDEPENDENTLY');
      await a.store.remove(ta, { path: 'notes/sharing.md', expectedRevision: (await a.store.read(ta, 'notes/sharing.md'))!.revision });
      await a.gateway.exportProjectMemory(ta);
      await b.gateway.importProjectMemory(tb);
      expect(
        memoryResultObject(await b.gateway.callTool({ ...tb, access: ['read'], name: 'memory_read_page', args: { path: 'notes/sharing.md' } })).found,
      ).toBe(false);
      await a.store.write(ta, { path: 'notes/sharing.md', body: 'CONCURRENT_A', expectedRevision: 0 });
      await b.store.write(tb, { path: 'notes/sharing.md', body: 'CONCURRENT_B', expectedRevision: 0 });
      await a.gateway.exportProjectMemory(ta);
      await expect(b.gateway.exportProjectMemory(tb)).rejects.toThrow('reconciliation');
      expect((await b.projection.status(tb)).conflicts.length).toBeGreaterThan(0);
      expect((await a.store.read(ta, 'notes/sharing.md'))?.body).toBe('CONCURRENT_A');
      expect((await b.store.read(tb, 'notes/sharing.md'))?.body).toBe('CONCURRENT_B');
    } finally {
      await a.db.destroy();
      await b.db.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });
}
