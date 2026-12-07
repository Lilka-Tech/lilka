import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { assertMemoryNoop, assertMemoryScopeConverged, readMemoryScopeSnapshot } from './memory-lifecycle.mjs';

test('SC04 actual SQLite scoped oracle preserves independent partitions and rejects body/identity/outbox changes', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'sc04-')),
    file = path.join(root, 'memory.sqlite');
  const db = new Database(file);
  db.exec(
    'CREATE TABLE native_memories(scope TEXT,path TEXT,id TEXT,revision INTEGER,deleted INTEGER,payload TEXT); CREATE TABLE native_memory_outbox(scope TEXT,path TEXT,revision INTEGER); CREATE TABLE native_memory_projection(scope TEXT,root TEXT,path TEXT,base TEXT,conflict TEXT,error TEXT)',
  );
  for (const scope of ['user:private', 'project:shared', 'project:off'])
    db.query('INSERT INTO native_memories VALUES (?,?,?,?,?,?)').run(scope, 'same.md', scope, 1, 0, JSON.stringify({ body: scope }));
  db.query('INSERT INTO native_memory_outbox VALUES (?,?,?)').run('project:off', 'same.md', 1);
  try {
    const before = await readMemoryScopeSnapshot(file, ['user:private', 'project:shared', 'project:off']);
    expect(Object.keys(before)).toHaveLength(3);
    for (const scope of Object.keys(before))
      expect(assertMemoryScopeConverged(before, { scope, id: scope, body: scope, outboxEmpty: scope !== 'project:off' }).id).toBe(scope);
    expect(() => assertMemoryScopeConverged(before, { scope: 'project:off', id: 'project:off', body: 'project:off' })).toThrow('OUTBOX_NOT_DRAINED');
    expect(() => assertMemoryScopeConverged(before, { scope: 'user:private', id: 'project:shared', body: 'project:shared' })).toThrow('SCOPE_OR_CANONICAL');
    const mutated = structuredClone(before);
    mutated['project:shared'].rows[0].payload = JSON.stringify({ body: 'changed' });
    expect(() => assertMemoryNoop(before, mutated)).toThrow('NOOP_CHANGED');
    expect(assertMemoryNoop(before, await readMemoryScopeSnapshot(file, Object.keys(before)))).toBe(true);
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
