import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { copyFile, mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryPrivateStorageService, HistoryStorageCapacityError } from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { HistorySourceSchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/history-source-schema-migration.seed';

it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)('admits serialized writes against physical usage and recovers after rejection', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-storage-admission-'));
  const host = process as NodeJS.Process & { resourcesPath?: string };
  const previous = host.resourcesPath,
    previousData = process.env.LILKA_DATA_DIR;
  try {
    await mkdir(join(directory, 'runtime/native'), { recursive: true });
    await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
    host.resourcesPath = directory;
    process.env.LILKA_DATA_DIR = directory;
    const owner = crypto.randomUUID(),
      root = join(directory, 'computer-history', owner);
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
    if (previousData === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousData;
    await rm(directory, { recursive: true, force: true });
  }
});

for (const segmented of [false, true])
  it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)(
    `rolls back staged text when physical quota refuses its screenshot (segment=${segmented})`,
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'lilka-capture-quota-'));
      const host = process as NodeJS.Process & { resourcesPath?: string };
      const previous = host.resourcesPath,
        previousData = process.env.LILKA_DATA_DIR;
      const db = await new DataSource({
        type: 'sqlite',
        database: ':memory:',
        synchronize: true,
        entities: [HistorySettingEntity, HistorySourceEntity],
      }).initialize();
      try {
        await new HistorySourceSchemaMigrationSeed(db).runPostListenBootstrap();
        await mkdir(join(directory, 'runtime/native'), { recursive: true });
        await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
        host.resourcesPath = directory;
        process.env.LILKA_DATA_DIR = directory;
        const owner = crypto.randomUUID(),
          files = new HistoryPrivateStorageService();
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
        const oldestId = crypto.randomUUID(),
          oldestPath = `${oldestId}.events.json`;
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
        await db.destroy();
        if (previous === undefined) delete host.resourcesPath;
        else host.resourcesPath = previous;
        if (previousData === undefined) delete process.env.LILKA_DATA_DIR;
        else process.env.LILKA_DATA_DIR = previousData;
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
