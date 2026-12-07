import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { DataSource } from 'typeorm';
import type { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService, nativeMemoryScope } from '@/server/lilka/memories/domain/services/native-memory-store.service';

const [mode, root, scopeId] = process.argv.slice(2);
if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR || !['hold', 'recover'].includes(mode) || !root || !scopeId)
  throw Error('D04_PRIVATE_CHILD_REQUIRED');
const parent = await realpath(process.env.LILKA_DATA_DIR),
  owned = await realpath(root),
  relative = path.relative(parent, owned);
if (relative.startsWith('..') || path.isAbsolute(relative) || !relative) throw Error('D04_PRIVATE_ROOT_REQUIRED');
process.env.LILKA_DATA_DIR = path.join(owned, 'native');
const watchdog = setTimeout(() => process.exit(124), 20000);
const db = await new DataSource({ type: 'sqlite', database: path.join(owned, 'memory.sqlite'), entities: [] }).initialize();
const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: scopeId } };
const store = new NativeMemoryStoreService(db),
  projection = new NativeMemoryProjectionService(store),
  file = 'facts/crash.md';
const hash = (body: string) => createHash('sha256').update(body).digest('hex');
const filesystem = (projection as unknown as { fs: PortableFilesystem }).fs;
try {
  await store.initialize();
  if (mode === 'hold') {
    const record = await store.write(input, { path: file, body: 'D04_COMMITTED_FILE_π🙂', expectedRevision: 0, requestKey: scopeId });
    const original = filesystem.writeTextAtomic.bind(filesystem);
    filesystem.writeTextAtomic = async (...args: Parameters<PortableFilesystem['writeTextAtomic']>) => {
      await original(...args);
      const document = await readFile(path.join(args[0], args[1]), 'utf8');
      const outbox = await db.query('SELECT scope,path,revision FROM native_memory_outbox WHERE scope=?', [nativeMemoryScope(input)]);
      process.stdout.write(
        JSON.stringify({
          phase: 'filesystem-committed-before-checkpoint-and-ack',
          pid: process.pid,
          recordId: record.id,
          revision: record.revision,
          file: path.join(args[0], args[1]),
          sha256: hash(document),
          outbox,
        }) + '\n',
      );
      await new Promise<void>(() => {});
    };
    await projection.reconcile(input);
    throw Error('D04_HOLD_GATE_UNEXPECTED_RETURN');
  }
  const before = await store.read(input, file);
  if (!before) throw Error('D04_RECORD_MISSING');
  const status = await projection.reconcile(input);
  if (status.errors.length || status.conflicts.length) throw Error('D04_RECONCILIATION_FAILED');
  const after = await store.read(input, file),
    document = await readFile(path.join((await projection.root(input))!, file), 'utf8');
  const outbox = await db.query('SELECT scope,path,revision FROM native_memory_outbox WHERE scope=?', [nativeMemoryScope(input)]);
  const query = db.query.bind(db);
  let noopWrites = 0;
  db.query = (async (sql: string, ...args: unknown[]) => {
    if (/^\s*(?:INSERT|UPDATE|DELETE|BEGIN|COMMIT|ROLLBACK|REPLACE|CREATE|ALTER|DROP)\b/i.test(sql)) noopWrites++;
    return Reflect.apply(query, db, [sql, ...args]);
  }) as typeof db.query;
  const noop = await projection.reconcile(input);
  if (noop.errors.length || noop.conflicts.length) throw Error('D04_NOOP_FAILED');
  process.stdout.write(
    JSON.stringify({
      phase: 'fresh-process-converged',
      pid: process.pid,
      beforeId: before.id,
      recordId: after?.id,
      revision: after?.revision,
      body: after?.body,
      sha256: hash(document),
      outbox,
      noopWrites,
    }) + '\n',
  );
} finally {
  clearTimeout(watchdog);
  await db.destroy();
}
