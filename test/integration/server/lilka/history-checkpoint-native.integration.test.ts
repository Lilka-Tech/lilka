import { Database } from 'bun:sqlite';
import { expect, it } from 'bun:test';
import { openOperationalSqliteSnapshot } from '@/server/lilka/memories/domain/services/operational-sqlite-snapshot';
import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { inspectCheckpointAncestry } from '@/server/lilka/memories/domain/services/git-checkpoint-inspection';
import { decodeGitCheckpointObject } from '@/server/lilka/memories/domain/services/git-checkpoint-object';
import { checkpointHead, checkpointObjectReader } from '@/server/lilka/memories/domain/services/git-checkpoint-reader';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

const binary = process.env.LILKA_CHECKPOINT_NATIVE_BINARY;
it.skipIf(!binary)('reads a clean SQLite image via native Node-API and refuses recovery siblings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-sqlite-native-test-'));
  const native = createRequire(import.meta.url)(binary!) as { harnessIo(...args: any[]): Promise<string> };
  try {
    await mkdir(join(root, 'db'));
    const source = new Database(':memory:');
    source.exec("CREATE TABLE fixture(value TEXT); INSERT INTO fixture VALUES ('synthetic')");
    const bytes = source.serialize();
    source.close();
    bytes[18] = 2;
    bytes[19] = 2;
    await writeFile(join(root, 'db/memory.sqlite'), bytes);
    const read = async () => JSON.parse(await native.harnessIo(root, 'db/memory.sqlite', 'readOperationalSqliteSnapshot', '', false, 'unused'));
    const snapshot = await read();
    expect(snapshot.error).toBeUndefined();
    const db = openOperationalSqliteSnapshot(Buffer.from(snapshot.value, 'hex'));
    let replacement: Buffer;
    try {
      expect(db.query('SELECT value FROM fixture').get()).toEqual({ value: 'synthetic' });
      db.exec('DELETE FROM fixture');
      replacement = db.serialize();
    } finally {
      db.close();
    }
    for (const suffix of ['wal', 'shm', 'journal']) {
      const path = join(root, `db/memory.sqlite-${suffix}`);
      await writeFile(path, '');
      expect((await read()).error).toBeDefined();
      await rm(path);
    }
    expect((await read()).error).toBeUndefined();
    const replace = async () =>
      JSON.parse(
        await native.harnessIo(
          root,
          'db/memory.sqlite',
          'replaceOperationalSqliteSnapshot',
          JSON.stringify({ expected: snapshot.value, replacement: replacement!.toString('hex') }),
          false,
          'memory.sqlite.replacement.tmp',
        ),
      );
    expect((await replace()).error).toBeUndefined();
    const reopened = openOperationalSqliteSnapshot(Buffer.from((await read()).value, 'hex'));
    try {
      expect(reopened.query('SELECT * FROM fixture').all()).toHaveLength(0);
    } finally {
      reopened.close();
    }
    expect((await replace()).error).toBeDefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it('native checkpoint diagnostics do not imply legacy Git or backup erasure', async () => {
  const gateway = new ScopedMemoryMcpGateway({ read: async () => ({ body: 'Synthetic' }) } as any, {} as any, new MemoryMcpToolPolicyService(), {} as any);
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'user' } };
  expect(await gateway.inspectOperationalCheckpoint(input, { path: 'memory.md', body: 'Synthetic' }, async () => {})).toEqual({
    state: 'present',
    commits: 0,
    objects: 0,
  });
  expect(await gateway.inspectOperationalCheckpoint(input, { path: 'memory.md', body: 'Different' }, async () => {})).toEqual({
    state: 'unknown',
    commits: 0,
    objects: 0,
  });
});

it.skipIf(!binary)('reads verified binary objects through the real native boundary and rejects redirected stores', async () => {
  const native = createRequire(import.meta.url)(binary!) as {
    harnessIo(root: string, relative: string, operation: string, content: string, immutable: boolean, temporary: string): Promise<string>;
  };
  const root = await mkdtemp(join(tmpdir(), 'lilka-checkpoint-native-test-'));
  try {
    const body = Buffer.from([0, 255, 128, 13, 10]);
    const raw = Buffer.concat([Buffer.from(`blob ${body.length}\0`), body]);
    const id = createHash('sha1').update(raw).digest('hex');
    const directory = join(root, '.git/objects', id.slice(0, 2));
    await mkdir(directory, { recursive: true });
    const file = join(directory, id.slice(2));
    const compressed = deflateSync(raw);
    await writeFile(file, compressed);
    const reader = checkpointObjectReader(root, async (base, path, limit) => {
      const result = JSON.parse(await native.harnessIo(base, path, 'readBinaryBounded', limit, false, 'unused'));
      if (result.error) throw new Error('Native read rejected');
      return result.value;
    });
    expect(decodeGitCheckpointObject(id, await reader(id, compressed.length)).body).toEqual(body);
    const add = async (type: string, value: Buffer) => {
      const encoded = Buffer.concat([Buffer.from(`${type} ${value.length}\0`), value]);
      const hash = createHash('sha1').update(encoded).digest('hex');
      const parent = join(root, '.git/objects', hash.slice(0, 2));
      await mkdir(parent, { recursive: true });
      await writeFile(join(parent, hash.slice(2)), deflateSync(encoded));
      return hash;
    };
    const fact = await add('blob', Buffer.from('synthetic retained fact'));
    const tree = await add('tree', Buffer.concat([Buffer.from('100644 fact.md\0'), Buffer.from(fact, 'hex')]));
    const head = await add('commit', Buffer.from(`tree ${tree}\n\nsynthetic checkpoint`));
    await mkdir(join(root, '.git/refs/heads'), { recursive: true });
    await writeFile(join(root, '.git/HEAD'), 'ref: refs/heads/main\n');
    await writeFile(join(root, '.git/refs/heads/main'), `${head}\n`);
    expect(
      await checkpointHead(
        root,
        async () => {},
        async (base, path, limit) => {
          const result = JSON.parse(await native.harnessIo(base, path, 'readBounded', limit, false, 'unused'));
          if (result.error) throw new Error('Native read rejected');
          return result.value;
        },
      ),
    ).toBe(head);
    expect(
      await inspectCheckpointAncestry({ head, path: ['fact.md'], expectedBody: 'synthetic retained fact', readObject: reader, authorize: async () => {} }),
    ).toMatchObject({ state: 'present', checkpoint: head, objects: 3 });
    expect(
      await inspectCheckpointAncestry({ head, path: ['other.md'], expectedBody: 'synthetic retained fact', readObject: reader, authorize: async () => {} }),
    ).toMatchObject({ state: 'unknown' });
    await expect(reader(id, compressed.length - 1)).rejects.toThrow('Native read rejected');
    await rm(file);
    await writeFile(join(root, 'outside'), compressed);
    await symlink(join(root, 'outside'), file);
    await expect(reader(id, compressed.length)).rejects.toThrow('Native read rejected');
    await rm(file);
    await rm(directory, { recursive: true });
    await mkdir(join(root, 'redirected'));
    await writeFile(join(root, 'redirected', id.slice(2)), compressed);
    await symlink(join(root, 'redirected'), directory, 'dir');
    await expect(reader(id, compressed.length)).rejects.toThrow('Native read rejected');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
