import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import type { SkillFilesystemContract } from '@/server/lilka/skills/domain/contracts/skill-filesystem.contract';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const directories: string[] = [];
const connections: DataSource[] = [];
afterEach(async () => {
  for (const connection of connections.splice(0).reverse()) if (connection.isInitialized) await connection.destroy();
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});
async function database() {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-skill-transaction-'));
  directories.push(directory);
  const db = await new DataSource({
    type: 'sqlite',
    database: join(directory, 'fixture.db'),
    enableWAL: true,
    busyTimeout: 100,
    entities: [SkillEntity, SkillFileEntity, SkillGroupEntity],
    synchronize: true,
  }).initialize();
  connections.push(db);
  await db.query('CREATE TABLE write_probe (value text)');
  const other = await new DataSource({ type: 'sqlite', database: join(directory, 'fixture.db'), enableWAL: true, busyTimeout: 100 }).initialize();
  connections.push(other);
  return { db, other };
}
async function assertNextWritesWork(db: DataSource, other: DataSource) {
  expect(db.createQueryRunner().isTransactionActive).toBe(false);
  await runSerializedTransaction(db, (manager) => manager.query("INSERT INTO write_probe VALUES ('app')"));
  await other.query("INSERT INTO write_probe VALUES ('external')");
  expect(await other.query('SELECT value FROM write_probe ORDER BY rowid')).toEqual([{ value: 'app' }, { value: 'external' }]);
}
it('closes the missing-skill migration transaction and allows subsequent writes from both connections', async () => {
  const { db, other } = await database();
  const filesystem = {
    changeSkillDirectory: async () => {
      throw new Error('filesystem must not run for a missing row');
    },
  } as unknown as SkillFilesystemContract;
  const service = new SkillMutationService(db, filesystem);
  expect(await service.migrateConflictingName('00000000-0000-4000-8000-000000000001', 'renamed')).toBeNull();
  await assertNextWritesWork(db, other);
});
it('rolls back an asynchronous filesystem failure before releasing the writer queue', async () => {
  const { db, other } = await database();
  const skill = await db.getRepository(SkillEntity).save({ name: 'Original', description: 'fixture' });
  const filesystem = {
    changeSkillDirectory: async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw new Error('asynchronous filesystem failure');
    },
  } as unknown as SkillFilesystemContract;
  const service = new SkillMutationService(db, filesystem);
  await expect(service.migrateConflictingName(skill.id, 'Renamed')).rejects.toThrow('asynchronous filesystem failure');
  expect(await other.query('SELECT name FROM skill_entity WHERE id = ?', [skill.id])).toEqual([{ name: 'Original' }]);
  await assertNextWritesWork(db, other);
});
