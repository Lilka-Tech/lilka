import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { reserveCurationRead } from '@/server/lilka/memories/domain/services/curation-read-budget';

it('persists aggregate read budgets across restart and serializes concurrent reservations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-history-budget-'));
  const open = () => new DataSource({ type: 'sqlite', database: join(directory, 'test.db') }).initialize();
  let db = await open();
  const limits = { calls: 2, textCharacters: 20, imageBytes: 10 };
  try {
    await reserveCurationRead(db, 'task-a', 10, 5, limits);
    await db.destroy();
    db = await open();
    const attempts = await Promise.allSettled(Array.from({ length: 3 }, () => reserveCurationRead(db, 'task-a', 10, 5, limits)));
    expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await db.query('SELECT calls, textCharacters, imageBytes FROM history_curation_read_budget WHERE taskId = ?', ['task-a'])).toEqual([
      { calls: 2, textCharacters: 20, imageBytes: 10 },
    ]);
    await expect(reserveCurationRead(db, 'task-b', 21, 0, limits)).rejects.toThrow('exhausted');
    await expect(reserveCurationRead(db, 'task-b', 0, 11, limits)).rejects.toThrow('exhausted');
    await reserveCurationRead(db, 'task-b', 20, 10, limits);
    await expect(reserveCurationRead(db, 'task-b', -1, 0, limits)).rejects.toThrow('Invalid');
  } finally {
    if (db.isInitialized) await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
