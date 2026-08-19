import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgencyStepOrderMigrationSeed } from '@/server/lilka/steps/outbound/seed/agency-step-order-migration.seed';

const directories: string[] = [];
afterEach(async () => {
  delete process.env.LILKA_REPAIR_AGENCY_STEP_ORDER;
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'lilka-step-order-'));
  directories.push(directory);
  const database = path.join(directory, 'lilka.db');
  const dataSource = new DataSource({
    type: 'sqlite',
    database,
    entities: [path.join(process.cwd(), 'src/server/lilka/**/*.entity.ts')],
    synchronize: true,
  });
  await dataSource.initialize();
  await dataSource.query('PRAGMA foreign_keys = OFF');
  const repository = dataSource.getRepository(StepEntity);
  const agencyId = '00000000-0000-4000-8000-000000000001';
  await repository.save([
    repository.create({
      id: '00000000-0000-4000-8000-000000000101',
      agencyId,
      name: 'Finalizado',
      stepKind: 'normal',
      order: 9_999,
      allowedNextStepIds: [],
    }),
    repository.create({
      id: '00000000-0000-4000-8000-000000000102',
      agencyId,
      name: 'Work A',
      stepKind: 'normal',
      order: 10_000,
      allowedNextStepIds: ['00000000-0000-4000-8000-000000000103'],
    }),
    repository.create({
      id: '00000000-0000-4000-8000-000000000103',
      agencyId,
      name: 'Work B',
      stepKind: 'quality_gate',
      order: 10_001,
      allowedNextStepIds: ['00000000-0000-4000-8000-000000000101'],
    }),
  ]);
  const seed = new AgencyStepOrderMigrationSeed({ info: () => {}, warn: () => {}, error: () => {} } as never, dataSource);
  return { directory, dataSource, repository, seed, agencyId };
}

describe('AgencyStepOrderMigrationSeed SQLite', () => {
  it('is explicit, creates a verified backup, preserves topology, and is a no-op on second execution', async () => {
    const { directory, dataSource, repository, seed } = await fixture();
    const before = (await repository.find()).map(({ id, parentId, allowedNextStepIds }) => ({ id, parentId, allowedNextStepIds }));

    await seed.onApplicationBootstrap();
    expect((await repository.find()).map((step) => step.order).sort((a, b) => a - b)).toEqual([9_999, 10_000, 10_001]);

    process.env.LILKA_REPAIR_AGENCY_STEP_ORDER = '1';
    await seed.onApplicationBootstrap();
    const repaired = await repository.find();
    expect(repaired.find((step) => step.name === 'Work A')?.order).toBe(0);
    expect(repaired.find((step) => step.name === 'Work B')?.order).toBe(1);
    expect(repaired.find((step) => step.name === 'Finalizado')?.stepKind).toBe('final');
    expect(repaired.map(({ id, parentId, allowedNextStepIds }) => ({ id, parentId, allowedNextStepIds }))).toEqual(before);
    expect(await seed.runRepair()).toBe(0);
    expect((await readdir(directory)).some((name) => name.endsWith('.bak'))).toBe(true);
    await dataSource.destroy();
  });

  it('rolls back every update in one agency when SQLite rejects an update', async () => {
    const { dataSource, repository, seed, agencyId } = await fixture();
    await dataSource.query(`CREATE TRIGGER abort_work_b BEFORE UPDATE ON step_entity WHEN OLD.name = 'Work B' BEGIN SELECT RAISE(ABORT, 'test rollback'); END`);

    expect(seed.repairAgency(agencyId as never)).rejects.toThrow('test rollback');
    const rows = await repository.find();
    expect(rows.find((step) => step.name === 'Work A')?.order).toBe(10_000);
    expect(rows.find((step) => step.name === 'Finalizado')?.stepKind).toBe('normal');
    await dataSource.destroy();
  });
});
