import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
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
    expect(await seed.run()).toEqual({ definitions: 6, diagnostics: 0 });
    expect(queries.every((query) => !/system_behavior_setting_entity|behavior_hook_binding_entity|"useRtk"|"injectMemoryContext"/i.test(query))).toBe(true);
    const rows = await new HookConfigurationRepository(db).listForOwner('project', projectId);
    expect(rows).toHaveLength(6);
    expect(rows.find((row) => row.migrationSource?.kind === 'project-rtk-default')).toMatchObject({ enabled: false, event: 'tool_calling_after' });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-memory-default')).toMatchObject({ enabled: true, event: 'user_message_before' });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-knowledge-default')).toMatchObject({ enabled: true, event: 'user_message_before' });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-compression-default')).toMatchObject({ enabled: true });
    expect(rows.find((row) => row.migrationSource?.kind === 'project-instructions-default')).toMatchObject({ enabled: true });
    expect(await db.getRepository(HookMigrationDiagnosticEntity).count()).toBe(0);
  });

  it('keeps edited Hook configuration and is idempotent', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    expect(await seed.run()).toEqual({ definitions: 6, diagnostics: 0 });
    const repository = db.getRepository(HookDefinitionEntity);
    const compression = (await repository.find({ where: { ownerId: projectId } })).find((row) => row.migrationSource?.kind === 'project-compression-default')!;
    compression.enabled = false;
    compression.order = 37;
    await repository.save(compression);
    expect(await seed.run()).toEqual({ definitions: 0, diagnostics: 0 });
    expect(await repository.findOneByOrFail({ id: compression.id })).toMatchObject({ enabled: false, order: 37 });
    expect(await repository.countBy({ ownerId: projectId })).toBe(6);
  });

  it('makes the default compression agent and its full prompt inspectable on both boundaries', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await seed.run();
    const hooks = await new HookConfigurationRepository(db).listForOwner('project', projectId);
    for (const event of ['context_compression_before', 'context_limit_reached']) {
      const hook = hooks.find((row) => row.event === event)!;
      expect(hook.actions[0]?.config).toMatchObject({
        kind: 'agent',
        agent: { type: 'agent', id: CONTEXT_COMPRESSOR_AGENT_ID },
        engineSource: 'conversation',
        memoryScope: 'none',
      });
      expect((hook.actions[0]?.config as any).inputTemplate).toContain('CONTEXT CHECKPOINT COMPACTION');
    }
  });

  it('upgrades the old empty native selector once without resetting later agent edits', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await seed.run();
    const hooks = await new HookConfigurationRepository(db).listForOwner('project', projectId);
    const before = hooks.find((row) => row.event === 'context_compression_before')!;
    const action = before.actions[0]!;
    await db.getRepository(HookActionEntity).update(action.id, {
      kind: 'transform',
      revision: 1,
      config: { id: action.id, kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'compression' }, config: {} },
    });
    await seed.run();
    expect(await db.getRepository(HookActionEntity).findOneByOrFail({ id: action.id })).toMatchObject({
      kind: 'agent',
      revision: 2,
      config: { engineSource: 'conversation' },
    });
    await db.getRepository(HookActionEntity).update(action.id, { revision: 3, config: { ...action.config, inputTemplate: 'user-edited compression prompt' } });
    await seed.run();
    expect(await db.getRepository(HookActionEntity).findOneByOrFail({ id: action.id })).toMatchObject({
      revision: 3,
      config: { inputTemplate: 'user-edited compression prompt' },
    });
  });

  it('upgrades only an untouched native selector and preserves a customized disabled compression policy', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await seed.run();
    const repository = new HookConfigurationRepository(db);
    const hooks = await repository.listForOwner('project', projectId);
    const before = hooks.find((row) => row.event === 'context_compression_before')!;
    const after = hooks.find((row) => row.event === 'context_limit_reached')!;
    await db.getRepository(HookDefinitionEntity).delete(after.id);
    await db.query('DELETE FROM hook_migration_marker WHERE identity = ?', [`project-compression-limit:${projectId}`]);
    await db.getRepository(HookDefinitionEntity).update(before.id, { enabled: false, revision: 2 });
    const action = before.actions[0]!;
    await db.getRepository(HookActionEntity).update(action.id, {
      kind: 'transform',
      revision: 2,
      config: {
        id: action.id,
        kind: 'transform',
        enabled: true,
        order: 0,
        condition: null,
        transform: { type: 'transform', id: 'compression' },
        config: { systemPrompt: 'custom preservation prompt' },
      },
    });
    await seed.run();
    const updated = await repository.listForOwner('project', projectId);
    for (const event of ['context_compression_before', 'context_limit_reached']) {
      const hook = updated.find((row) => row.event === event)!;
      expect(hook.enabled).toBe(false);
      expect(hook.actions[0]?.config).toMatchObject({ kind: 'transform', config: { systemPrompt: 'custom preservation prompt' } });
    }
  });

  it('repairs an early malformed default failure policy without altering custom actions', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await seed.run();
    const hooks = await new HookConfigurationRepository(db).listForOwner('project', projectId);
    const limit = hooks.find((row) => row.event === 'context_limit_reached')!;
    const action = limit.actions[0]!;
    await db.getRepository(HookActionEntity).update(action.id, { failurePolicy: { kind: 'abort' } as never });
    await seed.run();
    expect(await db.getRepository(HookActionEntity).findOneByOrFail({ id: action.id })).toMatchObject({
      failurePolicy: { kind: 'stop' },
      config: { inputTemplate: (action.config as any).inputTemplate },
    });
    await seed.run();
    expect(await db.getRepository(HookActionEntity).findOneByOrFail({ id: action.id })).toMatchObject({
      failurePolicy: { kind: 'stop' },
      revision: action.revision,
    });
  });

  it('creates defaults for a new Project and user memory only when requested', async () => {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await seed.ensureProjectDefaults(projectId);
    expect(await db.getRepository(HookDefinitionEntity).countBy({ ownerId: projectId })).toBe(6);
    const userId = randomUUID();
    await seed.ensureUserMemory(userId);
    await seed.ensureUserMemory(userId);
    expect(await db.getRepository(HookDefinitionEntity).countBy({ ownerType: 'user', ownerId: userId })).toBe(1);
  });
});
