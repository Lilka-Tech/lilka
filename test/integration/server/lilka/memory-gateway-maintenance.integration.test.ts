import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { nativeMemoryFixture } from '../../../shared/native-memory-fixture';

it('keeps legacy physical erasure unknown and rechecks authorization before native access', async () => {
  const root = await mkdtemp(join(tmpdir(), 'native-gateway-maintenance-'));
  const { db, gateway, store } = await nativeMemoryFixture(join(root, 'fixture.sqlite'));
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'maintenance' } };
  try {
    await store.write(input, { path: 'memory.md', body: 'CURRENT', expectedRevision: 0 });
    const authorize = async () => {};
    expect(await gateway.inspectOperationalCheckpoint(input, { path: 'memory.md', body: 'OLD' }, authorize)).toEqual({
      state: 'unknown',
      commits: 0,
      objects: 0,
    });
    await expect(gateway.forgetOperationalHistoricalSql(input, { path: 'memory.md', expectedBody: 'OLD' }, authorize, async () => {})).rejects.toThrow(
      'Legacy SQL',
    );
    await expect(
      gateway.callTool({
        ...input,
        access: ['forget'],
        name: 'memory_delete_page',
        args: { path: 'memory.md', expectedRevision: 1 },
        beforeCall: async () => {
          throw new Error('revoked');
        },
      }),
    ).rejects.toThrow('revoked');
    expect((await store.read(input, 'memory.md'))?.body).toBe('CURRENT');
    await expect(gateway.callTool({ ...input, access: ['forget'], name: 'memory_delete_page', args: { path: 'memory.md' } })).rejects.toThrow('arguments');
  } finally {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
