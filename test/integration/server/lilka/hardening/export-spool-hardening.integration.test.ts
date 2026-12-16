import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import type { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { type OwnedExportSpool, OwnedExportSpoolManager } from '@/server/lilka/messages/domain/services/owned-export-spool';
import { ConversationExportController } from '@/server/lilka/messages/inbound/routers/conversation-export.controller';

const id = '11111111-1111-4111-8111-111111111111';
const nonceA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  nonceB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function root(name: string) {
  if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
  return path.join(process.env.LILKA_DATA_DIR, `${name}-${randomUUID()}`);
}

const conversations = {
  findConversationMetadataById: async () => ({ id, title: 'fixture', kind: 'agent', surface: 'chat' }),
} as unknown as ConversationRepository;

function controller(messages: unknown, manager: OwnedExportSpoolManager) {
  return new ConversationExportController(conversations, messages as MessagesRepository, manager);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function text(stream: NodeJS.ReadableStream) {
  let output = '';
  for await (const chunk of stream) output += chunk.toString();
  return output;
}

test('export freezes one accepted database pass and redacts cross-field secrets from the immutable spool', async () => {
  const manager = new OwnedExportSpoolManager(root('export-frozen'), { owner: { pid: 1001, nonce: nonceA }, ownerAlive: () => true });
  let passes = 0;
  const row = { id: 'message', role: 'assistant', content: 'OPAQUE_FIXTURE_SECRET', providerMetadata: { apiKey: 'OPAQUE_FIXTURE_SECRET' } };
  const messages = {
    async *iterateDurableHistory() {
      passes++;
      yield row;
      row.content = 'LATE_DATABASE_VALUE';
      row.providerMetadata.apiKey = 'LATE_DATABASE_VALUE';
    },
  };
  const file = await controller(messages, manager).export(id, 'json', 'same-origin');
  const output = await text(file.getStream());
  expect(passes).toBe(1);
  expect(output).not.toContain('OPAQUE_FIXTURE_SECRET');
  expect(output).not.toContain('LATE_DATABASE_VALUE');
  expect(output).toContain('[REDACTED]');
  expect(manager.snapshot().usedBytes).toBe(0);
  expect(manager.snapshot().active).toBe(0);
});

test('prepass abandonment stops new rows and retains export capacity through cleanup', async () => {
  const entered = deferred(),
    write = deferred(),
    cleanupEntered = deferred(),
    cleanup = deferred();
  let rows = 0;
  class Gated extends OwnedExportSpoolManager {
    override async create(): Promise<OwnedExportSpool> {
      return {
        path: 'unused',
        write: async (_line, signal) => {
          entered.resolve();
          await write.promise;
          signal?.throwIfAborted();
        },
        finish: async () => {},
        cleanup: async () => {
          cleanupEntered.resolve();
          await cleanup.promise;
        },
      };
    }
  }
  const manager = new Gated(root('export-gated'));
  const messages = {
    async *iterateDurableHistory() {
      rows++;
      yield { id: 'one' };
      rows++;
      yield { id: 'two' };
    },
  };
  const instance = controller(messages, manager);
  const first = (await instance.export(id)).getStream();
  first.resume();
  await entered.promise;
  const second = (await instance.export(id)).getStream();
  const closed = new Promise<void>((resolve) => first.once('close', () => resolve()));
  first.destroy();
  await expect(instance.export(id)).rejects.toThrow('EXPORT_CAPACITY');
  write.resolve();
  await cleanupEntered.promise;
  expect(rows).toBe(1);
  await expect(instance.export(id)).rejects.toThrow('EXPORT_CAPACITY');
  cleanup.resolve();
  await closed;
  const third = (await instance.export(id)).getStream();
  second.destroy();
  third.destroy();
});

test('closing an export before generator startup releases capacity without creating a spool', async () => {
  let creates = 0;
  class Never extends OwnedExportSpoolManager {
    override async create() {
      creates++;
      throw Error('MUST_NOT_START');
    }
  }
  const instance = controller({ async *iterateDurableHistory() {} }, new Never(root('export-never')));
  const first = (await instance.export(id)).getStream(),
    second = (await instance.export(id)).getStream();
  await expect(instance.export(id)).rejects.toThrow('EXPORT_CAPACITY');
  first.destroy();
  const next = (await instance.export(id)).getStream();
  expect(creates).toBe(0);
  second.destroy();
  next.destroy();
});

test('per-request and shared spool quotas reserve before writes and release on cleanup', async () => {
  const manager = new OwnedExportSpoolManager(root('export-quotas'), {
    owner: { pid: 1001, nonce: nonceA },
    ownerAlive: () => true,
    requestBytes: 8,
    globalBytes: 4096,
  });
  const first = await manager.create();
  await first.write('12345678');
  await expect(first.write('x')).rejects.toThrow('EXPORT_SPOOL_CAPACITY');
  expect((await lstat(first.path)).size).toBe(8);
  await first.cleanup();
  expect(manager.snapshot().usedBytes).toBe(0);
  const shared = new OwnedExportSpoolManager(root('export-shared'), {
    owner: { pid: 1001, nonce: nonceA },
    ownerAlive: () => true,
    requestBytes: 2048,
    globalBytes: 1024,
  });
  const a = await shared.create(),
    b = await shared.create();
  await a.write('a'.repeat(400));
  await expect(b.write('b'.repeat(400))).rejects.toThrow('EXPORT_SPOOL_GLOBAL_CAPACITY');
  expect((await lstat(b.path)).size).toBe(0);
  await Promise.all([a.cleanup(), b.cleanup()]);
  expect(shared.snapshot().usedBytes).toBe(0);
});

test('orphan pruning requires a known nonce manifest and a dead fixture owner; live owners remain intact', async () => {
  const directory = root('export-orphan');
  const old = new OwnedExportSpoolManager(directory, { owner: { pid: 1001, nonce: nonceA }, ownerAlive: () => true });
  const abandoned = await old.create();
  await abandoned.write('secret');
  await abandoned.finish();
  const restart = new OwnedExportSpoolManager(directory, { owner: { pid: 1002, nonce: nonceB }, ownerAlive: (pid) => pid !== 1001 });
  const fresh = await restart.create();
  await expect(lstat(abandoned.path)).rejects.toThrow();
  await fresh.cleanup();
  const liveRoot = root('export-other-live'),
    live = new OwnedExportSpoolManager(liveRoot, { owner: { pid: 1001, nonce: nonceA }, ownerAlive: () => true });
  const retained = await live.create();
  await retained.write('keep');
  await retained.finish();
  const other = new OwnedExportSpoolManager(liveRoot, { owner: { pid: 1002, nonce: nonceB }, ownerAlive: () => true });
  await expect(other.create()).rejects.toThrow('EXPORT_SPOOL_OTHER_OWNER_ACTIVE');
  expect(await readFile(retained.path, 'utf8')).toBe('keep');
  await retained.cleanup();
});

test('spool rejects symlink roots and unknown nonce ownership without deleting target data', async () => {
  const target = root('export-symlink-target');
  await mkdir(target, { mode: 0o700 });
  await writeFile(path.join(target, 'keep'), 'keep');
  const link = root('export-symlink-root');
  await symlink(target, link);
  await expect(new OwnedExportSpoolManager(link, { ownerAlive: () => false }).create()).rejects.toThrow('EXPORT_SPOOL_ROOT_INVALID');
  expect(await readFile(path.join(target, 'keep'), 'utf8')).toBe('keep');
  const location = root('export-tampered'),
    manager = new OwnedExportSpoolManager(location, { owner: { pid: 1001, nonce: nonceA }, ownerAlive: () => true });
  const spool = await manager.create();
  await spool.finish();
  const ownerPath = path.join(path.dirname(spool.path), 'owner.json');
  const manifest = JSON.parse(await readFile(ownerPath, 'utf8'));
  manifest.nonce = nonceB;
  await writeFile(ownerPath, JSON.stringify(manifest));
  await expect(new OwnedExportSpoolManager(location, { owner: { pid: 1002, nonce: nonceB }, ownerAlive: () => false }).create()).rejects.toThrow(
    'EXPORT_SPOOL_MANIFEST_INVALID',
  );
  expect((await lstat(spool.path)).isFile()).toBe(true);
});

test('failed ownership cleanup retains quota and prevents accepting new export work', async () => {
  const manager = new OwnedExportSpoolManager(root('export-cleanup-failure'), { owner: { pid: 1001, nonce: nonceA }, ownerAlive: () => true });
  const spool = await manager.create();
  await spool.write('retained');
  await spool.finish();
  const ownerPath = path.join(path.dirname(spool.path), 'owner.json');
  const manifest = JSON.parse(await readFile(ownerPath, 'utf8'));
  manifest.nonce = nonceB;
  await writeFile(ownerPath, JSON.stringify(manifest));
  const charged = manager.snapshot().usedBytes;
  await expect(spool.cleanup()).rejects.toThrow('EXPORT_SPOOL_MANIFEST_INVALID');
  expect(manager.snapshot().usedBytes).toBe(charged);
  expect(manager.snapshot().cleanupRequired).toBe(true);
  await expect(manager.create()).rejects.toThrow('EXPORT_SPOOL_CLEANUP_REQUIRED');
  expect(await readFile(spool.path, 'utf8')).toBe('retained');
});
