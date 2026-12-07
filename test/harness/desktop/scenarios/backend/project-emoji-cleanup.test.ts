import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';

const logger = { setContext() {}, info() {}, debug() {}, warn() {}, error() {} } as never;
async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'emoji-cleanup-'));
  const db = await new DataSource({ type: 'sqlite', database: path.join(root, 'projects.sqlite'), entities: [ProjectEntity], synchronize: true }).initialize();
  const repo = db.getRepository(ProjectEntity),
    adapter = new ProjectRepositoryAdapter(logger, repo);
  const add = async (name: string, emoji: string | null, localFolderPath = path.join(root, name)) =>
    repo.save(
      repo.create({
        name,
        emoji,
        localFolderPath,
        description: 'Preserve this user description',
        ownerId: 'owned-fixture',
        linkedAgentIds: ['preserve-agent'],
        systemOneSettings: null,
      }),
    );
  const rows = () => db.query('SELECT * FROM project_entity ORDER BY id');
  const changes = async () => Number((await db.query('SELECT changes() affected'))[0].affected);
  const oldDates = () => db.query("UPDATE project_entity SET createdAt='2000-01-01 01:02:03',updatedAt='2001-02-03 04:05:06'");
  return {
    db,
    adapter,
    add,
    rows,
    changes,
    oldDates,
    close: async () => {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    },
  };
}
test('NULL project emojis produce zero updates and preserve full canonical rows across ensure-default and real SQLite reopen', async () => {
  const f = await fixture();
  try {
    const home = await f.add('Existing home', null, homedir());
    await f.add('Owned workspace', null);
    await f.oldDates();
    const before = await f.rows();
    await f.adapter.clearAllEmojis();
    expect(await f.changes()).toBe(0);
    expect(await f.rows()).toEqual(before);
    const ensured = await new EnsureDefaultProjectUseCase(logger, f.adapter).execute();
    expect(ensured.id).toBe(home.id);
    expect(await f.changes()).toBe(0);
    expect(await f.rows()).toEqual(before);
    await f.db.destroy();
    await f.db.initialize();
    await f.adapter.clearAllEmojis();
    expect(await f.changes()).toBe(0);
    expect(await f.rows()).toEqual(before);
  } finally {
    await f.close();
  }
});
test('legacy non-null and empty emojis clear exactly once; already-NULL rows and all other canonical fields stay unchanged', async () => {
  const f = await fixture();
  try {
    await f.add('Already clear', null);
    const legacy = await f.add('Legacy emoji', 'π🙂'),
      empty = await f.add('Legacy empty', '');
    await f.oldDates();
    const before = await f.rows();
    await f.adapter.clearAllEmojis();
    expect(await f.changes()).toBe(2);
    const after = await f.rows();
    expect(after).toHaveLength(before.length);
    for (const row of before) {
      const next = after.find((value: ProjectEntity) => value.id === row.id);
      if (row.id === legacy.id || row.id === empty.id) {
        expect(next.emoji).toBeNull();
        expect(next.updatedAt).not.toBe(row.updatedAt);
        expect(next).toEqual({ ...row, emoji: null, updatedAt: next.updatedAt });
      } else expect(next).toEqual(row);
    }
    await f.adapter.clearAllEmojis();
    expect(await f.changes()).toBe(0);
    expect(await f.rows()).toEqual(after);
    await f.db.destroy();
    await f.db.initialize();
    await f.adapter.clearAllEmojis();
    expect(await f.changes()).toBe(0);
    expect(await f.rows()).toEqual(after);
  } finally {
    await f.close();
  }
});
