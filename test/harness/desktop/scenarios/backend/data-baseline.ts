import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Logger, QueryRunner } from 'typeorm';
import { initializeLilkaDataSource } from '../../../../../src/server/lilka/bootstrap/initialize-lilka-data-source';
import { MemoryBackendKind, MemoryStoreScopeType } from '../../../../../src/server/lilka/memories/domain/memory-runtime.types';
import { NativeMemoryMigrationService } from '../../../../../src/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryProjectionService } from '../../../../../src/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '../../../../../src/server/lilka/memories/domain/services/native-memory-store.service';
import { NativeMemorySyncWorker } from '../../../../../src/server/lilka/memories/domain/services/native-memory-sync-worker.service';
import { ProjectEntity } from '../../../../../src/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '../../../../../src/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '../../../../../src/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '../../../../../src/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillFileSyncService } from '../../../../../src/server/lilka/skills/domain/services/skill-file-sync.service';
import { SkillValidatorService } from '../../../../../src/server/lilka/skills/domain/services/skill-validator.service';
import { QuerySkillsUseCase } from '../../../../../src/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { SkillsRegistry } from '../../../../../src/server/lilka/skills/outbound/adapters/skill.registry';
import { SkillRepositoryAdapter } from '../../../../../src/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { SkillFileRepositoryAdapter } from '../../../../../src/server/lilka/skills/outbound/adapters/skill-file.repository.adapter';
import { SkillFilesystemAdapter } from '../../../../../src/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { SkillInstallationOriginMigration } from '../../../../../src/server/lilka/skills/outbound/seed/skill-installation-origin.migration';
import { SkillScopeUniquenessMigration } from '../../../../../src/server/lilka/skills/outbound/seed/skill-scope-uniqueness.migration';
import { fixtureUuid, makeSkillsData } from '../../fixtures/datasets/skills-data';

const silent = { info() {}, warn() {}, debug() {}, error() {}, setContext() {} } as any;
export class QueryMetrics implements Logger {
  queries: string[] = [];
  logQuery(query: string, _parameters?: unknown[], _runner?: QueryRunner) {
    this.queries.push(query);
  }
  logQueryError() {}
  logQuerySlow() {}
  logSchemaBuild() {}
  logMigration() {}
  log() {}
  reset() {
    this.queries = [];
  }
  summary() {
    return {
      queries: this.queries.length,
      selects: this.queries.filter((query) => /^SELECT/i.test(query)).length,
      writes: this.queries.filter((query) => /^(?:INSERT|UPDATE|DELETE|REPLACE)/i.test(query)).length,
      transactions: this.queries.filter((query) => /^BEGIN/i.test(query)).length,
    };
  }
}
export async function createDataFixture(root: string, profile: 'small' | 'representative' = 'small') {
  if (
    !process.env.LILKA_HARNESS_RUN_ID ||
    !process.env.LILKA_DATA_DIR ||
    !path.isAbsolute(root) ||
    !path.resolve(root).startsWith(`${path.resolve(process.env.LILKA_DATA_DIR)}${path.sep}`)
  )
    throw new Error('PRIVATE_HARNESS_ROOT_REQUIRED');
  await mkdir(root, { recursive: true });
  const metrics = new QueryMetrics();
  const db = await initializeLilkaDataSource({
    type: 'sqlite',
    database: path.join(root, 'fixture.db'),
    entities: [SkillEntity, SkillFileEntity, SkillGroupEntity, ProjectEntity],
    synchronize: true,
    enableWAL: true,
    logging: ['query'],
    logger: metrics,
  });
  try {
    await new SkillInstallationOriginMigration(db).onModuleInit();
    // No duplicate names exist in a new fixture; a rename would violate its deterministic seed contract.
    await new SkillScopeUniquenessMigration(db, {
      migrateConflictingName: async () => {
        throw new Error('UNEXPECTED_FIXTURE_RENAME');
      },
    } as any).onModuleInit();
    const dataset = makeSkillsData({ profile });
    const projectId = fixtureUuid('data-baseline-project');
    await db.transaction(async (manager) => {
      for (let offset = 0; offset < dataset.skills.length; offset += 50)
        await manager.getRepository(SkillEntity).insert(
          dataset.skills.slice(offset, offset + 50).map((skill, index) => ({
            id: skill.id,
            name: skill.name,
            description: skill.description,
            originProjectId: (offset + index) % 2 ? projectId : null,
          })),
        );
      const files = dataset.skills.flatMap((skill) => skill.files.map((file) => ({ ...file, skill: { id: skill.id } })));
      for (let offset = 0; offset < files.length; offset += 50) await manager.getRepository(SkillFileEntity).insert(files.slice(offset, offset + 50) as any);
    });
    const repository = new SkillRepositoryAdapter(silent, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity));
    const querySkills = new QuerySkillsUseCase(silent, repository, new SkillValidatorService());
    return { db, metrics, dataset, projectId, repository, querySkills };
  } catch (error) {
    await db.destroy();
    throw error;
  }
}

export async function captureDataBaseline(root: string, profile: 'small' | 'representative') {
  const fixture = await createDataFixture(root, profile);
  const { db, metrics, dataset, repository, querySkills, projectId } = fixture;
  const results: Record<string, unknown> = {
    manifest: dataset.manifest,
    databaseKind: 'private SQLite file',
    schema:
      'production new-database initializeLilkaDataSource plus real skill-origin/scope migrations; domain integration slice, not packaged/full-app migration proof',
  };
  const measured = async (name: string, operation: () => Promise<unknown>) => {
    metrics.reset();
    const started = performance.now();
    const value = await operation();
    const result = { durationMs: performance.now() - started, ...metrics.summary() };
    results[name] = result;
    console.log(JSON.stringify({ phase: name, ...result }));
    return value;
  };
  try {
    results.indexes = await db.query('PRAGMA index_list(skill_file_entity)');
    results.queryPlan = await db.query('EXPLAIN QUERY PLAN SELECT * FROM skill_file_entity WHERE skillId=?', [dataset.skills[0].id]);
    const all = (await measured('D01_findAll', () => repository.findAll())) as Awaited<ReturnType<typeof repository.findAll>>;
    results.semantic = {
      skillCount: all.length,
      fileCount: all.reduce((count, skill) => count + skill.files.length, 0),
      contentBytes: all.reduce((count, skill) => count + skill.files.reduce((bytes, file) => bytes + Buffer.byteLength(file.content), 0), 0),
    };
    const scoped = (await measured('D02_projectOnly', async () => {
      const [skills, error] = await querySkills.execute({ projectId, includeGlobal: false });
      if (error || !skills) throw error ?? new Error('QUERY_FAILED');
      return skills;
    })) as typeof all;
    results.scopeSemantic = {
      actual: scoped.length,
      expected: Math.floor(dataset.skills.length / 2),
      crossProjectLeak: scoped.some((skill) => skill.originProjectId !== projectId),
    };
    return results;
  } finally {
    await db.destroy();
  }
}

export async function captureIdleAndBootstrapBaseline(root: string) {
  const fixture = await createDataFixture(root, 'small');
  const { db, metrics, dataset, repository, querySkills } = fixture;
  try {
    const fs = new SkillFilesystemAdapter(silent);
    let reads = 0;
    let comparedFiles = 0;
    const readDirectory = fs.readSkillDirectory.bind(fs);
    fs.readSkillDirectory = async (...args) => {
      reads++;
      const files = await readDirectory(...args);
      comparedFiles += files.length;
      return files;
    };
    const sync = new SkillFileSyncService(silent, repository, new SkillFileRepositoryAdapter(db.getRepository(SkillFileEntity)), fs, db);
    const registry = new SkillsRegistry(
      silent,
      querySkills,
      {
        execute: async () => {
          throw new Error('UNEXPECTED_FIXTURE_LEGACY_FILE');
        },
      } as any,
      sync,
      db,
    );
    await registry.runBootstrap();
    metrics.reset();
    reads = 0;
    comparedFiles = 0;
    const bootstrapStarted = performance.now();
    await registry.runBootstrap();
    const bootstrap = {
      durationMs: performance.now() - bootstrapStarted,
      ...metrics.summary(),
      readDirectories: reads,
      comparedFiles,
      skills: dataset.manifest.skillCount,
      files: dataset.manifest.totalFiles,
    };
    const store = new NativeMemoryStoreService(db);
    await store.initialize();
    const projection = new NativeMemoryProjectionService(store);
    const migration = new NativeMemoryMigrationService(store, projection);
    for (let index = 0; index < 3; index++) {
      const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: `fixture-user-${path.basename(root)}-${index}` } };
      await store.write(input, { path: 'facts/fact.md', body: `Deterministic scope ${index}`, expectedRevision: 0 });
      await migration.migrate(input);
    }
    let reconciliations = 0;
    const reconcile = projection.reconcile.bind(projection);
    projection.reconcile = (...args) => {
      reconciliations++;
      return reconcile(...args);
    };
    const worker = new NativeMemorySyncWorker(store, projection, migration);
    metrics.reset();
    const idleStarted = performance.now();
    await worker.tick();
    const idle = {
      durationMs: performance.now() - idleStarted,
      ...metrics.summary(),
      reconciliations,
      scopes: 3,
      expectedTargetReconciliations: 3,
      expectedTargetNoopWrites: 0,
    };
    await worker.onModuleDestroy();
    console.log(JSON.stringify({ phase: 'D03_reopen', ...bootstrap }));
    console.log(JSON.stringify({ phase: 'D04_unchangedTick', ...idle }));
    return { bootstrap, idle };
  } finally {
    await db.destroy();
  }
}

if (import.meta.main) {
  const data = process.env.LILKA_DATA_DIR;
  const output = process.env.LILKA_BASELINE_OUTPUT;
  if (!data || !output || !process.env.LILKA_HARNESS_RUN_ID) throw new Error('HARNESS_BASELINE_ENV_REQUIRED');
  const started = new Date().toISOString();
  const baseline: Record<string, unknown> = {
    phase: process.env.LILKA_BASELINE_PHASE ?? 'current-checkout',
    started,
    runtime: { bun: Bun.version, platform: process.platform, arch: process.arch },
    runId: process.env.LILKA_HARNESS_RUN_ID,
    limitations: [
      'Domain integration slices, not L2 packaged acceptance.',
      'No timing SLA or speedup inferred from one run.',
      'Interpret targets using the capture phase; domain timings are not packaged app acceptance.',
    ],
  };
  try {
    baseline.data = await captureDataBaseline(path.join(data, 'representative'), 'representative');
    await writeFile(output, JSON.stringify(baseline, null, 2));
    baseline.small = await captureIdleAndBootstrapBaseline(path.join(data, 'small'));
    baseline.complete = true;
  } catch (error) {
    baseline.complete = false;
    baseline.failure = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    await writeFile(output, JSON.stringify(baseline, null, 2));
  }
}
