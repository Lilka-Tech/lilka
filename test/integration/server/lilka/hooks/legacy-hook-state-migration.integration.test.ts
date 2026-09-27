import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/domain/entities/hook-migration-diagnostic.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { LegacyHookStateMigrationSeed } from '@/server/lilka/hooks/outbound/migration/legacy-hook-state-migration.seed';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';

describe('native Hook defaults', () => {
  let db: DataSource;
  let seed: LegacyHookStateMigrationSeed;
  const projectId = randomUUID();

  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [ProjectEntity, HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity, HookMigrationDiagnosticEntity],
    }).initialize();
    seed = new LegacyHookStateMigrationSeed(db);
  });
  afterEach(async () => {
    if (db.isInitialized) await db.destroy();
  });

  it('seeds configurable native defaults without consulting old settings or flags', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project', useRtk: true, injectMemoryContext: false });
    await db.query('CREATE TABLE "system_behavior_setting_entity" ("id" varchar PRIMARY KEY, "behaviorKey" varchar, "projectId" varchar, "enabled" boolean)');
    await db.query('CREATE TABLE "behavior_hook_binding_entity" ("id" varchar PRIMARY KEY, "projectId" varchar)');
    await db.query('INSERT INTO "system_behavior_setting_entity" VALUES (?, ?, ?, ?)', [randomUUID(), 'context-compression', projectId, 0]);
    await db.query('INSERT INTO "behavior_hook_binding_entity" VALUES (?, ?)', [randomUUID(), projectId]);
    const queries: string[] = [];
    (db as any).logger = {
      logQuery: (query: string) => queries.push(query),
      logQueryError: () => {},
      logQuerySlow: () => {},
      logSchemaBuild: () => {},
      logMigration: () => {},
      log: () => {},
    };
    expect(await seed.run()).toEqual({ definitions: 5, diagnostics: 0 });
    expect(queries.every((query) => !/system_behavior_setting_entity|behavior_hook_binding_entity|"useRtk"|"injectMemoryContext"/i.test(query))).toBe(true);
    const rows = await new HookConfigurationRepository(db).listForOwner('project', projectId);
    expect(rows).toHaveLength(5);
    expect(rows.find((row) => row.migrationSource?.kind === 'project-rtk-default')).toMatchObject({ enabled: false, event: 'tool_calling_after' });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-memory-default')).toMatchObject({ enabled: true, event: 'user_message_before' });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-knowledge-default')).toMatchObject({ enabled: true, event: 'user_message_before' });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-compression-default')).toMatchObject({ enabled: true });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-instructions-default')).toMatchObject({ enabled: true });
    expect(await db.getRepository(HookMigrationDiagnosticEntity).count()).toBe(0);
  });

  it('keeps edited Hook configuration and is idempotent', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    expect(await seed.run()).toEqual({ definitions: 5, diagnostics: 0 });
    const repository = db.getRepository(HookDefinitionEntity);
    const compression = (await repository.find({ where: { ownerId: projectId } })).find((row) => row.migrationSource?.kind === 'project-compression-default')!;
    compression.enabled = false;
    compression.order = 37;
    await repository.save(compression);
    expect(await seed.run()).toEqual({ definitions: 0, diagnostics: 0 });
    expect(await repository.findOneByOrFail({ id: compression.id })).toMatchObject({ enabled: false, order: 37 });
    expect(await repository.countBy({ ownerId: projectId })).toBe(5);
  });

  it('creates defaults for a new Project and user memory only when requested', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await seed.ensureProjectDefaults(projectId);
    expect(await db.getRepository(HookDefinitionEntity).countBy({ ownerId: projectId })).toBe(5);
    const userId = randomUUID();
    await seed.ensureUserMemory(userId);
    await seed.ensureUserMemory(userId);
    expect(await db.getRepository(HookDefinitionEntity).countBy({ ownerType: 'user', ownerId: userId })).toBe(1);
  });
});
