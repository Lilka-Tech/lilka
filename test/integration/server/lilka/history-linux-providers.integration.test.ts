import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { nativeMemoryFixture } from '../../../shared/native-memory-fixture';

it('reopens native SQLite private memory across restart and isolates unrelated principals without a platform provider', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'native-memory-restart-'));
  const database = join(directory, 'fixture.sqlite');
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: randomUUID() } };
  const marker = `PRIVATE_${randomUUID()}`;
  let fixture = await nativeMemoryFixture(database);
  try {
    await fixture.store.write(input, { path: 'facts/synthetic.md', body: marker, expectedRevision: 0 });
    await fixture.db.destroy();
    fixture = await nativeMemoryFixture(database);
    expect((await fixture.store.read(input, 'facts/synthetic.md'))?.body).toBe(marker);
    expect(await fixture.store.read({ ...input, scope: { ...input.scope, id: randomUUID() } }, 'facts/synthetic.md')).toBeNull();
  } finally {
    await fixture.db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
