import { afterAll, beforeAll, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { AgencyVersionListResponseSchema } from '@/server/lilka/agency-versions/inbound/dtos/agency-version.dto';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

let db: DataSource;
beforeAll(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true }).initialize();
}, 30000);
afterAll(async () => {
  if (db?.isInitialized) await db.destroy();
});
it('restores own legacy snapshot, keeps project ownership and rejects another agency version atomically', async () => {
  const p = await db.getRepository(ProjectEntity).save({ name: 'A' });
  const other = await db.getRepository(ProjectEntity).save({ name: 'B' });
  const store = db.getRepository(AgencyEntity);
  const a = await store.save({ name: 'A live', description: 'Live', projectId: p.id });
  const b = await store.save({ name: 'B live', description: 'Live', projectId: other.id });
  const versions = db.getRepository(AgencyVersionEntity);
  const legacy = await versions.save({
    agencyId: a.id,
    version: 0,
    isCurrent: false,
    snapshotJson: { id: a.id, name: 'A original', description: 'Original', projectId: other.id, originProjectId: other.id } as any,
  });
  const logger = { info() {}, error() {}, warn() {}, debug() {} } as any;
  const repo = new AgencyVersionRepository(versions, logger);
  const current = await repo.saveAsNewVersion(a.id);
  const foreign = await repo.saveAsNewVersion(b.id);
  expect(() => AgencyVersionListResponseSchema.parse([legacy, current, foreign])).not.toThrow();
  await expect(repo.markVersionAsCurrent(a.id, foreign.id)).rejects.toThrow('not found');
  expect((await versions.findOneByOrFail({ id: current.id })).isCurrent).toBe(true);
  expect((await versions.findOneByOrFail({ id: foreign.id })).isCurrent).toBe(true);
  await repo.markVersionAsCurrent(a.id, legacy.id);
  const restored = await store.findOneByOrFail({ id: a.id });
  expect(restored.name).toBe('A original');
  expect(restored.projectId).toBe(p.id);
  expect(restored.originProjectId).toBeNull();
  expect((await store.findOneByOrFail({ id: b.id })).name).toBe('B live');
  await db.query("CREATE TRIGGER reject_version_restore BEFORE UPDATE ON agency_entity BEGIN SELECT RAISE(ABORT,'injected restore failure'); END");
  await expect(repo.markVersionAsCurrent(a.id, current.id)).rejects.toThrow('injected restore failure');
  expect((await versions.findOneByOrFail({ id: legacy.id })).isCurrent).toBe(true);
  expect((await versions.findOneByOrFail({ id: current.id })).isCurrent).toBe(false);
});
