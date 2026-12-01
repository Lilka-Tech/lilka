import { describe, expect, it } from 'bun:test';
import path from 'node:path';
import { captureIdleAndBootstrapBaseline, createDataFixture } from './data-baseline';

function root(name: string) {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('RUN_WITH_PRIVATE_HARNESS_REQUIRED');
  return path.join(process.env.LILKA_DATA_DIR, name);
}

describe('D01 D02 D04 regressions; D03 disk-cache partial acceptance', () => {
  it('preserves full package contents and project isolation in a real SQLite file', async () => {
    const fixture = await createDataFixture(root('semantic'));
    try {
      const all = await fixture.repository.findAll();
      expect(all).toHaveLength(fixture.dataset.manifest.skillCount);
      expect(all.flatMap((skill) => skill.files)).toHaveLength(fixture.dataset.manifest.totalFiles);
      const [scoped, error] = await fixture.querySkills.execute({ projectId: fixture.projectId, includeGlobal: false });
      expect(error).toBeNull();
      expect(scoped?.length).toBe(fixture.dataset.skills.length / 2);
      expect(scoped?.every((skill) => skill.originProjectId === fixture.projectId)).toBe(true);
    } finally {
      await fixture.db.destroy();
    }
  });

  // Product regression targets. D03 covers disk-content reads only; full DB hydration remains pending.
  // Setup or runtime errors fail normally.
  it('D01 indexes skillId in the file-backed database', async () => {
    const fixture = await createDataFixture(root('D01-index'));
    try {
      const plan = await fixture.db.query('EXPLAIN QUERY PLAN SELECT * FROM skill_file_entity WHERE skillId=?', [fixture.dataset.skills[0].id]);
      expect(plan.some((row: { detail: string }) => /SEARCH .*USING INDEX/i.test(row.detail))).toBe(true);
    } finally {
      await fixture.db.destroy();
    }
  });

  it('D01 batches file hydration within SQLite bind limits', async () => {
    const fixture = await createDataFixture(root('D01-bulk'));
    try {
      fixture.metrics.reset();
      await fixture.repository.findAll();
      const contentQueries = fixture.metrics.queries.filter((query) => /SELECT.*skill_file_entity/i.test(query));
      expect(contentQueries.length).toBe(Math.ceil(fixture.dataset.manifest.skillCount / 500));
    } finally {
      await fixture.db.destroy();
    }
  });

  it('D02 scopes package reads in SQL', async () => {
    const fixture = await createDataFixture(root('D02-scope'));
    try {
      fixture.metrics.reset();
      await fixture.querySkills.execute({ projectId: fixture.projectId, includeGlobal: false });
      const skillRead = fixture.metrics.queries.find((query) => /^SELECT.*FROM "skill_entity"/i.test(query));
      expect(skillRead).toBeDefined();
      expect(skillRead).toContain('WHERE');
      expect(skillRead?.slice(skillRead.indexOf('WHERE'))).toContain('originProjectId');
    } finally {
      await fixture.db.destroy();
    }
  });

  it('D03 skips package content reads when durable revision and metadata are unchanged', async () => {
    const result = await captureIdleAndBootstrapBaseline(root('D03-warm'));
    expect(result.bootstrap.comparedFiles).toBe(0);
  });

  it('D04 reconciles once per scope without writing on no change', async () => {
    const result = await captureIdleAndBootstrapBaseline(root('D04-idle'));
    expect(result.idle.reconciliations).toBe(result.idle.scopes);
    expect(result.idle.writes).toBe(0);
  });
});

it('D01 existing-db lookup migration is idempotent and preserves files', async () => {
  const fixture = await createDataFixture(root('legacy-index'));
  try {
    const { migrateSkillFileLookupSchema } = await import('../../../../../src/server/lilka/bootstrap/initialize-lilka-data-source');
    await fixture.db.query('DROP INDEX "IDX_skill_file_entity_skillId"');
    await migrateSkillFileLookupSchema(fixture.db);
    await migrateSkillFileLookupSchema(fixture.db);
    expect((await fixture.db.query('SELECT COUNT(*) count FROM skill_file_entity'))[0].count).toBe(fixture.dataset.manifest.totalFiles);
    const plan = await fixture.db.query('EXPLAIN QUERY PLAN SELECT * FROM skill_file_entity WHERE skillId=?', [fixture.dataset.skills[0].id]);
    expect(plan.some((row: { detail: string }) => /USING INDEX/.test(row.detail))).toBe(true);
  } finally {
    await fixture.db.destroy();
  }
});

it('D01 large IN batches preserve all files and missing/duplicate ID semantics', async () => {
  const fixture = await createDataFixture(root('batch-boundary'), 'representative');
  try {
    const ids = fixture.dataset.skills.map((skill) => skill.id);
    fixture.metrics.reset();
    const rows = await fixture.repository.findByIds([...ids, ids[0], '00000000-0000-4000-a000-000000000000']);
    expect(rows.length).toBe(fixture.dataset.manifest.skillCount);
    expect(rows.flatMap((skill) => skill.files).length).toBe(fixture.dataset.manifest.totalFiles);
    expect(fixture.metrics.queries.filter((query) => /SELECT.*skill_file_entity/i.test(query)).length).toBe(Math.ceil(ids.length / 500));
    expect(await fixture.repository.findByIds([])).toEqual([]);
    expect(await fixture.repository.findByIds(['00000000-0000-4000-a000-000000000000'])).toEqual([]);
  } finally {
    await fixture.db.destroy();
  }
});

it('D02 combines project/global/readOnly scopes without changing the full-package contract', async () => {
  const fixture = await createDataFixture(root('scope-matrix'));
  try {
    const target = fixture.dataset.skills[1];
    await fixture.db.query('UPDATE skill_entity SET originCapabilityId=? WHERE id=?', ['fixture-capability', target.id]);
    const query = async (options: Record<string, unknown>) => {
      const [rows, error] = await fixture.querySkills.execute(options);
      if (error || !rows) throw error ?? new Error('missing rows');
      return rows;
    };
    expect((await query({ projectId: fixture.projectId })).length).toBe(10);
    expect((await query({ projectId: fixture.projectId, includeGlobal: false })).length).toBe(5);
    const writable = await query({ projectId: fixture.projectId, includeReadOnly: false });
    expect(writable.length).toBe(4);
    expect(writable.every((skill) => skill.originProjectId === fixture.projectId && !skill.originCapabilityId && skill.files.length > 0)).toBe(true);
    expect((await query({ includeGlobal: false })).length).toBe(5);
    await fixture.db.query('UPDATE skill_entity SET originProjectId=? WHERE id=?', ['', fixture.dataset.skills[0].id]);
    await fixture.db.query('UPDATE skill_entity SET originCapabilityId=? WHERE id=?', ['', fixture.dataset.skills[3].id]);
    expect((await query({ projectId: fixture.projectId })).length).toBe(10);
    expect((await query({ includeGlobal: false })).length).toBe(5);
    expect((await query({ projectId: fixture.projectId, includeReadOnly: false })).length).toBe(4);
    expect(await query({ projectId: '00000000-0000-4000-a000-000000000000', includeGlobal: false })).toEqual([]);
  } finally {
    await fixture.db.destroy();
  }
});

it('D04 no-op suppression preserves external Markdown updates, outbox acknowledgement and single flight', async () => {
  const fixture = await createDataFixture(root('memory-convergence'));
  try {
    const { NativeMemoryStoreService } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-store.service');
    const { NativeMemoryProjectionService } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-projection.service');
    const { NativeMemoryMigrationService } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-migration.service');
    const { NativeMemorySyncWorker } = await import('../../../../../src/server/lilka/memories/domain/services/native-memory-sync-worker.service');
    const { readFile, writeFile } = await import('node:fs/promises');
    const store = new NativeMemoryStoreService(fixture.db);
    await store.initialize();
    const projection = new NativeMemoryProjectionService(store);
    const migration = new NativeMemoryMigrationService(store, projection);
    const input: any = { backend: 'operational', scope: { type: 'user', id: 'candidate-convergence' } };
    await store.write(input, { path: 'facts/known.md', body: 'before', expectedRevision: 0 });
    await migration.migrate(input);
    const worker = new NativeMemorySyncWorker(store, projection, migration);
    let calls = 0;
    const real = projection.reconcile.bind(projection);
    projection.reconcile = (...args) => {
      calls++;
      return real(...args);
    };
    fixture.metrics.reset();
    await Promise.all([worker.tick(), worker.tick(), worker.tick()]);
    expect(calls).toBe(1);
    expect(fixture.metrics.summary().writes).toBe(0);
    const file = path.join((await projection.root(input))!, 'facts/known.md');
    await writeFile(file, `${await readFile(file, 'utf8')}\nexternal update`);
    await worker.tick();
    expect((await store.read(input, 'facts/known.md'))?.body).toContain('external update');
    const current = (await store.read(input, 'facts/known.md'))!;
    await store.write(input, { path: 'facts/known.md', body: 'database update', expectedRevision: current.revision });
    await worker.tick();
    expect(await readFile(file, 'utf8')).toContain('database update');
    expect((await fixture.db.query('SELECT COUNT(*) count FROM native_memory_outbox'))[0].count).toBe(0);
    fixture.metrics.reset();
    await worker.tick();
    expect(fixture.metrics.summary().writes).toBe(0);
    await worker.onModuleDestroy();
  } finally {
    await fixture.db.destroy();
  }
});

it('D03 persistent marker survives adapter recreation and repairs missing/changed/corrupt files', async () => {
  const { SkillFilesystemAdapter } = await import('../../../../../src/server/lilka/skills/outbound/adapters/skill-filesystem.adapter');
  const { resolveSkillStorageRoot } = await import('../../../../../src/server/lilka/skills/domain/services/skill-storage-root');
  const { readFile, writeFile, rm, stat, utimes } = await import('node:fs/promises');
  const logger: any = { info() {}, warn() {}, debug() {}, error() {} };
  const files = [
    { path: 'SKILL.md', content: '# Valid fixture package\n' },
    { path: 'references/note.md', content: 'known reference' },
  ];
  const first = new SkillFilesystemAdapter(logger);
  await first.syncSkillToFilesystem('d03-fixture', files, { reuseIdentical: true });
  const recreated = new SkillFilesystemAdapter(logger);
  let reads = 0;
  const real = recreated.readSkillDirectory.bind(recreated);
  recreated.readSkillDirectory = async (...args) => {
    reads++;
    return real(...args);
  };
  await recreated.syncSkillToFilesystem('d03-fixture', files, { reuseIdentical: true });
  expect(reads).toBe(0);
  const directory = path.join(resolveSkillStorageRoot(), 'd03-fixture');
  const target = path.join(directory, 'references/note.md');
  const previous = await stat(target);
  await writeFile(target, 'X'.repeat(Buffer.byteLength(files[1].content)));
  await utimes(target, previous.atime, previous.mtime);
  expect((await stat(target)).size).toBe(previous.size);
  await recreated.syncSkillToFilesystem('d03-fixture', files, { reuseIdentical: true });
  expect(await readFile(target, 'utf8')).toBe('known reference');
  await rm(target);
  await recreated.syncSkillToFilesystem('d03-fixture', files, { reuseIdentical: true });
  expect(await readFile(target, 'utf8')).toBe('known reference');
  const changed = [files[0], { path: 'references/note.md', content: 'new database revision' }];
  await recreated.syncSkillToFilesystem('d03-fixture', changed, { reuseIdentical: true });
  expect(await readFile(target, 'utf8')).toBe('new database revision');
  await writeFile(path.join(directory, 'extra.md'), 'unexpected');
  await recreated.syncSkillToFilesystem('d03-fixture', changed, { reuseIdentical: true });
  expect(await Bun.file(path.join(directory, 'extra.md')).exists()).toBe(false);
  await recreated.removeSkillDirectory('d03-fixture');
  expect(await Bun.file(target).exists()).toBe(false);
});

it('nested serialized writer/transaction and parallel queue complete without deadlock', async () => {
  const fixture = await createDataFixture(root('nested-coordinator'));
  try {
    const { serializeDataSourceWrite, runSerializedTransaction } = await import('../../../../../src/server/shared/helpers/sqlite-write-coordinator.helper');
    const order: string[] = [];
    await Promise.all([
      serializeDataSourceWrite(fixture.db, () =>
        runSerializedTransaction(fixture.db, async (manager) => {
          order.push('outer');
          await serializeDataSourceWrite(fixture.db, () =>
            runSerializedTransaction(fixture.db, async (nested) => {
              expect(nested).toBe(manager);
              await nested.query('SELECT 1');
              order.push('inner');
            }),
          );
        }),
      ),
      serializeDataSourceWrite(fixture.db, async () => {
        await fixture.db.query('SELECT 1');
        order.push('next');
      }),
    ]);
    expect(order).toEqual(['outer', 'inner', 'next']);
  } finally {
    await fixture.db.destroy();
  }
});
