import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import {
  installSkillStartupObservability,
  observeSkillFilesystem,
  recordSkillPackageOutcome,
  skillStartupDiagnostics,
  withSkillStartupPhase,
} from '@/server/shared/helpers/skill-startup-observability';
import { SkillStartupDiagnosticsSchema } from '@/server/shared/types/skill-startup-diagnostics';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'startup-observe-'));
  const db = new DataSource({
    type: 'sqlite',
    database: path.join(root, 'lilka.db'),
  });
  installSkillStartupObservability(db);
  await withSkillStartupPhase(db, 'database-initialize', async () => {
    await db.initialize();
    await db.query('SELECT 1 initialized');
    return db;
  });
  await db.query('CREATE TABLE skill_file_entity(id TEXT,content TEXT)');
  await db.query('INSERT INTO skill_file_entity VALUES(?,?)', ['id', 'π🙂']);
  return {
    root,
    db,
    close: async () => {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    },
  };
}
test('actual SQLite runner counts each query once, failed statements and conservative aliases without changing transactions', async () => {
  const f = await fixture();
  try {
    const before = skillStartupDiagnostics(f.db);
    expect(before.phases.find((p) => p.phase === 'database-initialize')!.sqlStatements).toBeGreaterThan(0);
    const query = f.db.createQueryRunner().query;
    installSkillStartupObservability(f.db);
    expect(f.db.createQueryRunner().query).toBe(query);
    await withSkillStartupPhase(f.db, 'skill-catalog', async () => {
      expect(await f.db.query('SELECT COUNT(*) count FROM skill_file_entity')).toEqual([{ count: 1 }]);
      expect((await f.db.query('SELECT "f".* FROM skill_file_entity "f"'))[0].content).toBe('π🙂');
      await f.db.query('WITH c AS (SELECT content FROM skill_file_entity) SELECT content AS opaque FROM c');
      await expect(f.db.query('SELECT content FROM skill_file_entity_missing')).rejects.toThrow();
    });
    const phase = skillStartupDiagnostics(f.db).phases.find((p) => p.phase === 'skill-catalog')!;
    expect(phase.sqlStatements).toBe(4);
    expect(phase.sqlFailed).toBe(1);
    expect(phase.contentSelects).toBe(2);
    expect(phase.metadataSelects).toBe(1);
    expect(phase.contentBytes).toBe(6);
    expect(phase.contentUnknownRows).toBe(1);
    await expect(
      withSkillStartupPhase(f.db, 'skill-revisions', () =>
        f.db.transaction(async (manager) => {
          await manager.query('INSERT INTO skill_file_entity VALUES(?,?)', ['rollback', 'no']);
          throw Error('ROLLBACK_SENTINEL');
        }),
      ),
    ).rejects.toThrow('ROLLBACK_SENTINEL');
    expect((await f.db.query('SELECT COUNT(*) count FROM skill_file_entity'))[0].count).toBe(1);
    expect(skillStartupDiagnostics(f.db).phases.find((p) => p.phase === 'skill-revisions')!.failed).toBe(1);
    expect(SkillStartupDiagnosticsSchema.safeParse(skillStartupDiagnostics(f.db)).success).toBe(true);
  } finally {
    await f.close();
  }
});
test('real filesystem unchanged revision reads cache/stats only; corrupt package rebuild performs observed content I/O', async () => {
  const f = await fixture();
  const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
  Object.defineProperty(adapter, 'skillsDir', {
    value: path.join(f.root, 'skills'),
  });
  const files = [
    { path: 'SKILL.md', content: 'π🙂 ORIGINAL' },
    { path: 'manifest.json', content: '{}' },
  ];
  try {
    await withSkillStartupPhase(f.db, 'skill-materialization', () =>
      adapter.syncSkillToFilesystem('fixture-skill', files, {
        sourceRevision: 'r1',
      }),
    );
    const initial = skillStartupDiagnostics(f.db).phases.find((p) => p.phase === 'skill-materialization')!;
    expect(initial.fsContentWrites).toBe(2);
    expect(initial.fsContentReads).toBe(2);
    await withSkillStartupPhase(f.db, 'skill-materialization', async () => {
      expect(await adapter.hasCurrentRevision('fixture-skill', 'r1')).toBe(true);
      recordSkillPackageOutcome('skipped');
    });
    const warm = skillStartupDiagnostics(f.db).phases.find((p) => p.phase === 'skill-materialization')!;
    expect(warm.fsContentReads).toBe(initial.fsContentReads);
    expect(warm.fsContentWrites).toBe(initial.fsContentWrites);
    expect(warm.fsCacheReads).toBeGreaterThan(initial.fsCacheReads);
    expect(warm.packagesSkipped).toBe(1);
    await writeFile(path.join(f.root, 'skills', 'fixture-skill', 'SKILL.md'), 'CORRUPT');
    await withSkillStartupPhase(f.db, 'skill-materialization', async () => {
      expect(await adapter.hasCurrentRevision('fixture-skill', 'r1')).toBe(false);
      await adapter.syncSkillToFilesystem('fixture-skill', files, {
        sourceRevision: 'r1',
      });
      recordSkillPackageOutcome('rebuilt');
    });
    const repaired = skillStartupDiagnostics(f.db).phases.find((p) => p.phase === 'skill-materialization')!;
    expect(repaired.fsContentReads).toBeGreaterThan(warm.fsContentReads);
    expect(repaired.fsContentWrites).toBeGreaterThan(warm.fsContentWrites);
    expect(repaired.packagesRebuilt).toBe(1);
    expect(repaired.active).toBe(0);
  } finally {
    await f.close();
  }
});
test('observer never invokes result getters or changes promise/error identity; runtime phase set stays bounded', async () => {
  let getterCalls = 0;
  const row = Object.defineProperty({}, 'content', {
    get() {
      getterCalls++;
      throw Error('GETTER_MUST_NOT_RUN');
    },
  });
  const operation = Promise.resolve([row]);
  const runner = {
    query() {
      return operation;
    },
  };
  const db = {
    createQueryRunner() {
      return runner;
    },
  } as unknown as DataSource;
  installSkillStartupObservability(db);
  await withSkillStartupPhase(db, 'skill-catalog', async () => {
    expect(db.createQueryRunner().query('SELECT content FROM skill_file_entity')).toBe(operation);
    expect(await operation).toEqual([row]);
  });
  expect(getterCalls).toBe(0);
  expect(skillStartupDiagnostics(db).phases[0].instrumentationFailed).toBe(1);
  await expect(withSkillStartupPhase(db, 'unknown' as any, async () => undefined)).rejects.toThrow('PHASE_INVALID');
  expect(skillStartupDiagnostics(db).phases).toHaveLength(1);
  await withSkillStartupPhase(db, 'skill-materialization', async () => {
    await observeSkillFilesystem('content-write', async () => undefined, Number.MAX_SAFE_INTEGER);
  });
  expect(skillStartupDiagnostics(db).phases.find((p) => p.phase === 'skill-materialization')!.countersSaturated).toBe(true);
});
test('late SQL settlement stays visible as in-flight; detached descendants cannot start new attributed queries', async () => {
  let resolve!: () => void;
  const held = new Promise<any[]>((r) => {
    resolve = () => r([]);
  });
  const runner = { query: () => held };
  const db = { createQueryRunner: () => runner } as unknown as DataSource;
  installSkillStartupObservability(db);
  let late!: Promise<void>;
  await withSkillStartupPhase(db, 'skill-catalog', async () => {
    db.createQueryRunner().query('SELECT id FROM skill_entity');
    late = held.then(async () => {
      await db.createQueryRunner().query('SELECT id FROM skill_entity');
    });
  });
  expect(skillStartupDiagnostics(db).phases[0]).toMatchObject({
    active: 0,
    sqlInFlight: 1,
    sqlStatements: 1,
  });
  resolve();
  await late;
  expect(skillStartupDiagnostics(db).phases[0]).toMatchObject({
    active: 0,
    sqlInFlight: 0,
    sqlStatements: 1,
  });
});
