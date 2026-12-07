import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { AppearanceBackgroundEntity } from '@/server/lilka/backgrounds/domain/entities/appearance-background.entity';
import { AppearanceBackgroundRepository } from '@/server/lilka/backgrounds/domain/repositories/appearance-background.repository';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

test('appearance activation keeps exactly one active background on concurrent same-connection reads and invalid IDs preserve state', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const root = path.join(process.env.LILKA_DATA_DIR, `background-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const columns = Object.fromEntries(
    getMetadataArgsStorage()
      .columns.filter((column) => column.target === AppearanceBackgroundEntity)
      .map((column) => [
        column.propertyName,
        { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}), ...(column.mode === 'updateDate' ? { updateDate: true } : {}) },
      ]),
  );
  const schema = new EntitySchema<AppearanceBackgroundEntity>({
    name: 'AppearanceBackgroundEntity',
    target: AppearanceBackgroundEntity,
    tableName: 'appearance_background_entity',
    columns: columns as any,
    indices: [{ name: 'idx_appearance_background_active_unique', columns: ['isActive'], unique: true, where: '"isActive" = 1' }],
  });
  const db = await new DataSource({ type: 'sqlite', database: path.join(root, 'background.db'), entities: [schema], synchronize: true }).initialize();
  try {
    const raw = db.getRepository(AppearanceBackgroundEntity),
      repository = new AppearanceBackgroundRepository(raw, db);
    const a = '10000000-0000-4000-8000-000000000001',
      b = '10000000-0000-4000-8000-000000000002';
    const old = new Date('2020-01-01T00:00:00Z');
    await raw.save([
      { id: a, name: 'A', isActive: false, isBuiltin: true, definition: { renderer: 'react-bits', effect: 'none' }, createdAt: old, updatedAt: old },
      { id: b, name: 'B', isActive: true, isBuiltin: true, definition: { renderer: 'react-bits', effect: 'none' }, createdAt: old, updatedAt: old },
    ] as any);
    // Keep the actual immediate unique index: reverse row-order switching must also succeed.
    const first = await repository.activate(a as any);
    expect(first.isActive).toBe(true);
    expect((await repository.findActive()).id).toBe(a);
    expect((await raw.findOneByOrFail({ id: a as any })).updatedAt.getTime()).toBeGreaterThan(old.getTime());
    const runner = db.createQueryRunner(),
      original = runner.query.bind(runner);
    let updates = 0,
      hold = true;
    let paused!: () => void, release!: () => void;
    const pausedSignal = new Promise<void>((resolve) => {
        paused = resolve;
      }),
      releaseSignal = new Promise<void>((resolve) => {
        release = resolve;
      });
    runner.query = async (...args: any[]) => {
      const result = await original(...(args as Parameters<typeof original>));
      if (/^UPDATE\s/i.test(args[0]) && args[0].includes('appearance_background_entity')) {
        updates++;
        if (hold) {
          hold = false;
          paused();
          await releaseSignal;
        }
      }
      return result;
    };
    const activation = repository.activate(b as any);
    await pausedSignal;
    // This call originates OUTSIDE the writer's AsyncLocalStorage context.
    let readSettled = false;
    const during = repository.findActive().then((row) => {
      readSettled = true;
      return row;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(readSettled).toBe(false);
    // The immediate unique index permits zero only inside the writer's two-statement transition.
    expect(await raw.countBy({ isActive: true })).toBe(0);
    release();
    await activation;
    expect((await during).id).toBe(b);
    const reads: Promise<AppearanceBackgroundEntity>[] = [];
    const writes = Array.from({ length: 20 }, (_, i) => {
      const write = repository.activate((i % 2 ? a : b) as any);
      reads.push(repository.findActive());
      return write;
    });
    const results = await Promise.allSettled(writes),
      observed = await Promise.all(reads);
    expect(results.every((row) => row.status === 'fulfilled')).toBe(true);
    expect(observed.every((row) => row.isActive)).toBe(true);
    expect(updates).toBe(42);
    expect(await raw.countBy({ isActive: true })).toBe(1);
    expect((await runSerializedTransaction(db, () => repository.findActive())).isActive).toBe(true);
    expect(await db.query("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_appearance_background_active_unique'")).toHaveLength(1);
    const before = await raw.find({ order: { id: 'ASC' } });
    await expect(repository.activate('10000000-0000-4000-8000-000000009999' as any)).rejects.toThrow('not found');
    expect(await raw.find({ order: { id: 'ASC' } })).toEqual(before);
  } finally {
    await db.destroy();
  }
});
