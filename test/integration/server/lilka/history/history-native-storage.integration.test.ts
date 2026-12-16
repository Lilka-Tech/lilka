import 'reflect-metadata';
import { Database } from 'bun:sqlite';
import { describe, expect, it } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { inspectCheckpointAncestry } from '@/server/lilka/memories/domain/services/git-checkpoint-inspection';
import { decodeGitCheckpointObject } from '@/server/lilka/memories/domain/services/git-checkpoint-object';
import { checkpointHead, checkpointObjectReader } from '@/server/lilka/memories/domain/services/git-checkpoint-reader';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import {
  HistoryPrivateStorageService,
  HistoryStorageBusyError,
  HistoryStorageCapacityError,
} from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { historyStorageInventory } from '@/server/lilka/memories/domain/services/history-storage-inventory';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { openOperationalSqliteSnapshot } from '@/server/lilka/memories/domain/services/operational-sqlite-snapshot';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { createLilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace, overrideProcessEnv } from '../../../../harnesses/temp-workspace';
import { nativeMemoryFixture } from '../../../../shared/native-memory-fixture';

describe('history-private-storage', () => {
  it('stores immutable private evidence through native containment and rejects symlink reads', async () => {
    const workspace = createTempWorkspace('lilka-history-storage-');
    const directory = workspace.root;
    const host = process as NodeJS.Process & { resourcesPath?: string };
    const previousResources = host.resourcesPath;
    const restoreEnv = overrideProcessEnv({ LILKA_DATA_DIR: directory });
    try {
      if (process.env.LILKA_CHECKPOINT_NATIVE_BINARY) {
        await mkdir(join(directory, 'runtime/native'), { recursive: true });
        await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY, join(directory, 'runtime/native/harness-fs.node'));
        host.resourcesPath = directory;
      }
      const owner = randomUUID();
      const files = new HistoryPrivateStorageService();
      const filename = `${randomUUID()}.events.json`;
      await files.write(owner, filename, { text: 'private fixture' });
      expect(await files.read(owner, filename)).toEqual({ text: 'private fixture' });
      await expect(files.write(owner, filename, { text: 'replacement' })).rejects.toThrow();
      if (process.platform !== 'win32') expect((await stat(join(directory, 'computer-history', owner))).mode & 0o777).toBe(0o700);
      await expect(files.read(owner, '../outside')).rejects.toThrow('Invalid');
      const alias = `${randomUUID()}.events.json`;
      await symlink(join(directory, 'computer-history', owner, filename), join(directory, 'computer-history', owner, alias));
      await expect(files.read(owner, alias)).rejects.toThrow();
      await expect(files.write(owner, `${randomUUID()}.events.json`, {})).rejects.toThrow();
      await expect(files.remove(owner, alias)).rejects.toThrow('Unsafe history removal target');
      expect(await files.read(owner, filename)).toEqual({ text: 'private fixture' });
      // Remove only the synthetic link as fixture cleanup, not through the service.
      await rm(join(directory, 'computer-history', owner, alias));
      await files.remove(owner, filename);
      await expect(files.read(owner, filename)).rejects.toThrow('Private history artifact is unavailable or invalid');
      const oversized = `${randomUUID()}.events.json`;
      await files.write(owner, oversized, 'x'.repeat(9 * 1024 * 1024));
      await expect(files.read(owner, oversized)).rejects.toThrow('Private history artifact is unavailable or invalid');
      process.env.LILKA_DATA_DIR = 'relative-private-history-profile';
      await expect(files.write(owner, filename, { text: 'must not be persisted in the working directory' })).rejects.toThrow('absolute');
    } finally {
      if (previousResources === undefined) delete host.resourcesPath;
      else host.resourcesPath = previousResources;
      restoreEnv();
      workspace.cleanup();
    }
  });
});

describe('history-linux-providers', () => {
  it('reopens native SQLite private memory across restart and isolates unrelated principals without a platform provider', async () => {
    const workspace = createTempWorkspace('native-memory-restart-');
    const database = workspace.path('fixture.sqlite');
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
      workspace.cleanup();
    }
  });
});

describe('history-checkpoint-native', () => {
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
});

describe('history-storage-admission', () => {
  it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)('admits serialized writes against physical usage and recovers after rejection', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-storage-admission-'));
    const host = process as NodeJS.Process & { resourcesPath?: string };
    const previous = host.resourcesPath;
    const restoreEnv = overrideProcessEnv({ LILKA_DATA_DIR: directory });
    try {
      await mkdir(join(directory, 'runtime/native'), { recursive: true });
      await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
      host.resourcesPath = directory;
      const owner = crypto.randomUUID();
      const root = join(directory, 'computer-history', owner);
      await mkdir(root, { recursive: true, mode: 0o700 });
      await writeFile(join(root, 'unindexed.json'), '{}', { mode: 0o600 });
      const service = new HistoryPrivateStorageService();
      const paths = [0, 1].map(() => `${crypto.randomUUID()}.events.json`);
      const outcomes = await Promise.allSettled(paths.map((path) => service.write(owner, path, 'ab', 8)));
      expect(outcomes.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
      expect(await service.inventory(owner, async () => {})).toMatchObject({ bytes: 6, files: 3 }); // includes zero-byte lock
      let unnecessaryReclaim = false;
      await service.write(owner, paths[0]!, 'ab', 6, async () => {
        unnecessaryReclaim = true;
      });
      expect(unnecessaryReclaim).toBe(false);
      const inventory = service.inventory.bind(service);
      service.inventory = async () => ({ bytes: 0, files: 0, observedAt: new Date().toISOString() });
      try {
        await expect(service.write(owner, `${crypto.randomUUID()}.events.json`, 'ab', 8)).rejects.toBeInstanceOf(HistoryStorageCapacityError);
      } finally {
        service.inventory = inventory;
      }
      expect(await service.inventory(owner, async () => {})).toMatchObject({ bytes: 6, files: 3 });
      const deficits: number[] = [];
      await expect(
        service.write(owner, `${crypto.randomUUID()}.events.json`, 'ab', 8, async (bytes) => {
          deficits.push(bytes); // No eligible indexed sources: nothing was freed.
        }),
      ).rejects.toThrow('budget exceeded');
      expect(deficits).toEqual([2]);
      expect(await service.inventory(owner, async () => {})).toMatchObject({ bytes: 6, files: 3 });
      await expect(
        service.write(owner, `${crypto.randomUUID()}.events.json`, 'ab', 8, async () => {
          // A desktop writer can consume capacity while server maintenance runs.
          await writeFile(join(root, 'concurrent.json'), '{}', { mode: 0o600 });
        }),
      ).rejects.toThrow('budget exceeded');
      expect(await service.inventory(owner, async () => {})).toMatchObject({ bytes: 8, files: 4 });
      await rm(join(root, 'concurrent.json'));
      await service.remove(owner, paths[0]!);
      await service.write(owner, paths[1]!, 'ab', 8);
      expect(await service.inventory(owner, async () => {})).toMatchObject({ bytes: 6, files: 3 });
      await expect(service.write(owner, `${crypto.randomUUID()}.events.json`, 'ab', 3)).rejects.toThrow('budget exceeded');
      expect(await service.inventory(owner, async () => {})).toMatchObject({ bytes: 6, files: 3 });
    } finally {
      if (previous === undefined) delete host.resourcesPath;
      else host.resourcesPath = previous;
      restoreEnv();
      await rm(directory, { recursive: true, force: true });
    }
  });

  for (const segmented of [false, true]) {
    it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)(
      `rolls back staged text when physical quota refuses its screenshot (segment=${segmented})`,
      async () => {
        const directory = await mkdtemp(join(tmpdir(), 'lilka-capture-quota-'));
        const host = process as NodeJS.Process & { resourcesPath?: string };
        const previous = host.resourcesPath;
        const restoreEnv = overrideProcessEnv({ LILKA_DATA_DIR: directory });
        const dbHarness = await createLilkaDbHarness({ entities: [HistorySettingEntity, HistorySourceEntity] });
        const db = dbHarness.dataSource;
        try {
          await mkdir(join(directory, 'runtime/native'), { recursive: true });
          await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
          host.resourcesPath = directory;
          const owner = crypto.randomUUID();
          const files = new HistoryPrivateStorageService();
          const staged: string[] = [];
          const write = files.write.bind(files);
          files.write = async (...args: Parameters<HistoryPrivateStorageService['write']>) => {
            await write(...args);
            staged.push(args[1]);
          };
          const service = new HistoryService(db, { execute: async () => ({ activeAccountId: owner }) } as any, files);
          const maxBytes = 64 * 1024 ** 2;
          const setting = await service.configure({ policy: HistoryPolicySchema.parse({ enabled: true, maxBytes }) });
          const event = {
            deviceId: setting.deviceId,
            policyVersion: setting.version,
            sequence: 0,
            sessionId: crypto.randomUUID(),
            observedAt: new Date().toISOString(),
            localDate: '2026-09-08',
            appId: 'fixture',
            title: 'fixture',
            text: 'Synthetic quota fixture',
            accessibilityAvailable: true,
          };
          const root = join(directory, 'computer-history', owner);
          await mkdir(root, { recursive: true, mode: 0o700 });
          const filler = join(root, 'unindexed.json');
          await writeFile(filler, '', { mode: 0o600 });
          const second = { ...event, sequence: 1 };
          const occupied = maxBytes - Buffer.byteLength(JSON.stringify(event)) - (segmented ? Buffer.byteLength(JSON.stringify(second)) : 0) - 1;
          await truncate(filler, occupied);
          const screenshot = {
            mimeType: 'image/png' as const,
            data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF3sAAAAASUVORK5CYII=',
          };
          const ingest = () =>
            segmented ? service.ingestSegment({ events: [event, { ...second, screenshot }] }, owner) : service.ingest({ ...event, screenshot }, owner);
          await expect(ingest()).rejects.toThrow('budget exceeded');
          expect(staged.length).toBe(segmented ? 2 : 1);
          expect(staged.every((path) => path.endsWith('.events.json'))).toBe(true);
          expect(await db.getRepository(HistorySourceEntity).count()).toBe(0);
          expect(await files.inventory(owner, async () => {})).toMatchObject({ bytes: occupied, files: 2 });
          expect((await service.setting()).lastCaptureAt).toBeNull();
          expect(await db.query('SELECT id FROM history_capture_segment')).toEqual([]);
          // Retry the identical source identities after making room; a failed
          // admission must not have left receipts that suppress real publication.
          await truncate(filler, occupied - 2048);
          const oldestId = crypto.randomUUID();
          const oldestPath = `${oldestId}.events.json`;
          await files.write(owner, oldestPath, 'x'.repeat(2046), maxBytes);
          await db.getRepository(HistorySourceEntity).save({
            id: oldestId,
            principalId: owner,
            deviceId: setting.deviceId,
            sourceKey: 'oldest-synthetic',
            kind: 'computer-history',
            policyVersion: setting.version,
            hash: 'a'.repeat(64),
            observedAt: new Date(Date.now() - 1000),
            localDate: event.localDate,
            textPath: oldestPath,
            byteSize: 2048,
            screenshotBytes: 0,
            state: 'available',
          });
          await ingest();
          expect((await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: oldestId })).state).toBe('expired');
          expect(await db.getRepository(HistorySourceEntity).countBy({ state: 'available' })).toBe(segmented ? 2 : 1);
          expect((await files.inventory(owner, async () => {})).files).toBe(segmented ? 5 : 4);
          expect((await service.setting()).lastCaptureAt).toBeInstanceOf(Date);
        } finally {
          await dbHarness.close();
          if (previous === undefined) delete host.resourcesPath;
          else host.resourcesPath = previous;
          restoreEnv();
          await rm(directory, { recursive: true, force: true });
        }
      },
    );
  }
});

describe('history-storage-busy-native', () => {
  it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY || !process.env.LILKA_NATIVE_LOCK_TEST_BINARY)(
    'maps actual interprocess lock contention and writes only after the holder exits',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'lilka-native-busy-'));
      const host = process as NodeJS.Process & { resourcesPath?: string };
      const previous = host.resourcesPath;
      const restoreEnv = overrideProcessEnv({ LILKA_DATA_DIR: directory });
      let child: ReturnType<typeof Bun.spawn> | undefined;
      try {
        await mkdir(join(directory, 'runtime/native'), { recursive: true });
        await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
        host.resourcesPath = directory;
        const owner = crypto.randomUUID();
        const root = join(directory, 'computer-history', owner);
        await mkdir(root, { recursive: true, mode: 0o700 });
        child = Bun.spawn([process.env.LILKA_NATIVE_LOCK_TEST_BINARY!, '--exact', 'git_tests::history_lock_child_fixture', '--nocapture'], {
          env: { ...process.env, LILKA_NATIVE_LOCK_FIXTURE: root },
          stdout: 'ignore',
          stderr: 'ignore',
        });
        const deadline = Date.now() + 5000;
        for (;;) {
          if (
            await access(join(root, 'ready')).then(
              () => true,
              () => false,
            )
          )
            break;
          if (Date.now() >= deadline || child.exitCode !== null) throw new Error('Native lock fixture failed to become ready');
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        const files = new HistoryPrivateStorageService();
        const name = `${crypto.randomUUID()}.events.json`;
        await expect(files.write(owner, name, {}, 1024)).rejects.toBeInstanceOf(HistoryStorageBusyError);
        await expect(access(join(root, name))).rejects.toThrow();
        const independentOwner = crypto.randomUUID();
        await files.write(independentOwner, name, { independent: true }, 1024);
        expect(await files.read(independentOwner, name)).toEqual({ independent: true });
        await expect(files.write(owner, name, {}, 1024)).rejects.toBeInstanceOf(HistoryStorageBusyError);
        child.kill('SIGKILL');
        await child.exited;
        await files.write(owner, name, {}, 1024);
        expect(await files.read(owner, name)).toEqual({});
        await access(join(root, '.history-quota.lock'));
      } finally {
        if (child && child.exitCode === null) child.kill('SIGKILL');
        if (child) await child.exited;
        if (previous === undefined) delete host.resourcesPath;
        else host.resourcesPath = previous;
        restoreEnv();
        await rm(directory, { recursive: true, force: true });
      }
    },
    10000,
  );
});

describe('history-storage-inventory', () => {
  it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)(
    'counts unindexed files and desktop queues through native containment and rejects redirects',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'lilka-storage-inventory-'));
      const host = process as NodeJS.Process & { resourcesPath?: string };
      const previous = host.resourcesPath;
      try {
        await mkdir(join(directory, 'runtime/native'), { recursive: true });
        await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
        host.resourcesPath = directory;
        const root = join(directory, 'private');
        await mkdir(join(root, 'desktop-pending'), { recursive: true });
        await mkdir(join(root, 'desktop-status-pending'));
        await writeFile(join(root, 'unindexed.events.json'), 'abc');
        await writeFile(join(root, 'desktop-pending', 'receipt.json'), '12345');
        await writeFile(join(root, 'desktop-status-pending', 'event.json'), '{}');
        expect(await historyStorageInventory(root, async () => {})).toMatchObject({ bytes: 10, files: 3 });
        await mkdir(join(root, 'desktop-pending', 'unexpected-nested'));
        await expect(historyStorageInventory(root, async () => {})).rejects.toThrow();
        await rm(join(root, 'desktop-pending', 'unexpected-nested'), { recursive: true });
        await expect(
          historyStorageInventory(root, async () => {
            throw new Error('account revoked');
          }),
        ).rejects.toThrow('account revoked');
        await symlink(join(directory, 'runtime'), join(root, 'redirect'));
        await expect(historyStorageInventory(root, async () => {})).rejects.toThrow();
        const oversized = join(directory, 'oversized');
        await mkdir(oversized);
        // Bounded fixture creation; streaming counts beyond the former listing cap.
        for (let start = 0; start < 4097; start += 64) {
          await Promise.all(Array.from({ length: Math.min(64, 4097 - start) }, (_, index) => writeFile(join(oversized, `fixture-${start + index}`), '')));
        }
        expect(await historyStorageInventory(oversized, async () => {})).toMatchObject({ files: 4097, bytes: 0 });
      } finally {
        if (previous === undefined) delete host.resourcesPath;
        else host.resourcesPath = previous;
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
});

describe('history-storage-process-race', () => {
  for (const mixed of [false, true]) {
    it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)(
      `admits only one competing process and preserves retries at the shared quota (desktop status=${mixed})`,
      async () => {
        const directory = await mkdtemp(join(tmpdir(), 'lilka-quota-race-'));
        const children: ReturnType<typeof Bun.spawn>[] = [];
        try {
          await mkdir(join(directory, 'runtime/native'), { recursive: true });
          await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
          for (let round = 0; round < 4; round++) {
            const owner = crypto.randomUUID();
            const root = join(directory, 'computer-history', owner);
            await mkdir(root, { recursive: true, mode: 0o700 });
            const writers = [0, 1].map((index) => {
              const artifact = `${crypto.randomUUID()}.events.json`;
              const ready = join(directory, `ready-${round}-${index}`);
              const child = Bun.spawn(
                [
                  process.execPath,
                  join(import.meta.dir, '../fixtures/history-quota-writer.ts'),
                  directory,
                  owner,
                  artifact,
                  ready,
                  mixed && index === 1 ? 'status' : 'server',
                ],
                {
                  env: { ...process.env, LILKA_DATA_DIR: directory },
                  stdin: 'pipe',
                  stdout: 'pipe',
                  stderr: 'pipe',
                },
              );
              children.push(child);
              return { child, ready };
            });
            const deadline = Date.now() + 5000;
            while (
              !(
                await Promise.all(
                  writers.map(({ ready }) =>
                    access(ready).then(
                      () => true,
                      () => false,
                    ),
                  ),
                )
              ).every(Boolean)
            ) {
              if (Date.now() >= deadline || writers.some(({ child }) => child.exitCode !== null)) throw new Error('Writer did not reach barrier');
              await Bun.sleep(10);
            }
            for (const { child } of writers) {
              child.stdin.write('go');
              child.stdin.end();
            }
            const results = await Promise.all(
              writers.map(async ({ child }) => {
                const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
                return { code, error, output: output.trim() };
              }),
            );
            expect(results.map(({ code, error }) => ({ code, error }))).toEqual([
              { code: 0, error: '' },
              { code: 0, error: '' },
            ]);
            expect(results.map(({ output }) => output).sort()).toEqual(['capacity', 'written']);
            const names = await readdir(root);
            const artifacts = names.filter((name) => name.endsWith('.events.json'));
            const statuses = mixed ? await readdir(join(root, 'desktop-status-pending')) : [];
            expect(artifacts.length + statuses.length).toBe(1);
            expect(names.length).toBe(1 + artifacts.length + (mixed ? 1 : 0));
            const paths = [
              ...artifacts.map((name) => join(root, name)),
              ...statuses.map((name) => join(root, 'desktop-status-pending', name)),
              join(root, '.history-quota.lock'),
            ];
            const bytes = (await Promise.all(paths.map((path) => stat(path)))).reduce((sum, item) => sum + item.size, 0);
            expect(bytes).toBeLessThanOrEqual(512);
            expect(bytes).toBeGreaterThan(0);
            if (artifacts.length) expect(JSON.parse(await readFile(join(root, artifacts[0]!), 'utf8'))).toBe('x'.repeat(510));
            else expect(JSON.parse(await readFile(join(root, 'desktop-status-pending', statuses[0]!), 'utf8')).event.state).toBe('permission-required');
          }
        } finally {
          for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
          await Promise.all(children.map((child) => child.exited));
          await rm(directory, { recursive: true, force: true });
        }
      },
      20000,
    );
  }
});
