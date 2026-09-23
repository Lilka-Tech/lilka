import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/domain/entities/hook-migration-diagnostic.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { LegacyHookStateMigrationSeed } from '@/server/lilka/hooks/outbound/migration/legacy-hook-state-migration.seed';
import { ScopedRetrievalActions } from '@/server/lilka/hooks/outbound/retrieval/scoped-retrieval-actions';
import { encodeCompressionHookSelection } from '@/server/lilka/messages/domain/services/compression-hook-selection';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolHookLifecycleService } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import { applyRtkToolOutputTransform } from '@/server/lilka/tools/outbound/tools/system/bash/rtk-output-transform';

describe('legacy Hook state migration', () => {
  let db: DataSource;
  let migration: LegacyHookStateMigrationSeed;
  const projectId = randomUUID();
  const memoryProjectId = randomUUID();

  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [ProjectEntity, HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity, HookMigrationDiagnosticEntity],
    }).initialize();
    await db.query('CREATE TABLE "system_behavior_setting_entity" ("id" varchar PRIMARY KEY, "behaviorKey" varchar, "projectId" varchar, "enabled" boolean)');
    await db.query('CREATE TABLE "behavior_hook_binding_entity" ("id" varchar PRIMARY KEY, "projectId" varchar)');
    migration = new LegacyHookStateMigrationSeed(db);
  });
  afterEach(async () => {
    if (db.isInitialized) await db.destroy();
  });

  async function seed() {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Legacy', useRtk: true, injectMemoryContext: false });
    await db.getRepository(ProjectEntity).save({ id: memoryProjectId, name: 'Legacy memory', useRtk: false, injectMemoryContext: true });
    await db.query('INSERT INTO "system_behavior_setting_entity" ("id", "behaviorKey", "projectId", "enabled") VALUES (?, ?, ?, ?)', [
      randomUUID(),
      'memory-extraction',
      projectId,
      0,
    ]);
    await db.query('INSERT INTO "system_behavior_setting_entity" ("id", "behaviorKey", "projectId", "enabled") VALUES (?, ?, ?, ?)', [
      randomUUID(),
      'chronicle',
      null,
      1,
    ]);
    await db.query('INSERT INTO "behavior_hook_binding_entity" ("id", "projectId") VALUES (?, ?)', [randomUUID(), projectId]);
    await db.query('INSERT INTO "behavior_hook_binding_entity" ("id", "projectId") VALUES (?, ?)', [randomUUID(), randomUUID()]);
  }

  it('maps every owned source to a Hook and every orphan to a diagnostic', async () => {
    await seed();
    expect(db.entityMetadatas.some((item) => item.tableName === 'system_behavior_setting_entity' || item.tableName === 'behavior_hook_binding_entity')).toBe(
      false,
    );
    expect(await migration.run()).toEqual({ definitions: 8, diagnostics: 4 });
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(8);
    expect(await db.getRepository(HookMigrationDiagnosticEntity).count()).toBe(4);
  });
  it('guards incomplete old tables without registering their entities', async () => {
    await db.query('ALTER TABLE "system_behavior_setting_entity" RENAME TO "old_setting"');
    await db.query('CREATE TABLE "system_behavior_setting_entity" ("id" varchar PRIMARY KEY)');
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Legacy partial' });
    expect(await migration.run()).toEqual({ definitions: 4, diagnostics: 0 });
  });
  it('reads only Hook tables for a normal runtime configuration query after migration', async () => {
    await seed();
    await migration.run();
    const queries: string[] = [];
    (db as any).logger = {
      logQuery: (query: string) => queries.push(query),
      logQueryError: () => {},
      logQuerySlow: () => {},
      logSchemaBuild: () => {},
      logMigration: () => {},
      log: () => {},
    };
    await new HookConfigurationRepository(db).listForOwner('project', projectId);
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.every((query) => !/system_behavior_setting_entity|behavior_hook_binding_entity/i.test(query))).toBe(true);
    expect(queries.some((query) => query.includes('hook_definition_entity'))).toBe(true);
  });
  it('maps RTK to the common tool-after transform', async () => {
    await seed();
    await migration.run();
    const row = (await db.getRepository(HookDefinitionEntity).find({ relations: { actions: true } })).find(
      (item) => item.migrationSource?.id === `${projectId}:useRtk`,
    )!;
    expect(row).toMatchObject({ boundary: 'tool', phase: 'after', enabled: true });
    expect((row.actions[0]!.config as any).transform.id).toBe('rtk');
  });
  it('preserves a disabled memory-injection outcome', async () => {
    await seed();
    await migration.run();
    const row = (await db.getRepository(HookDefinitionEntity).find({ relations: { actions: true } })).find((item) =>
      item.migrationSource?.id.endsWith(':injectMemoryContext'),
    )!;
    expect(row).toMatchObject({ boundary: 'context', phase: 'before', enabled: false, actions: [{ enabled: false }] });
  });
  it('records customized Behavior settings for explicit review instead of creating an inert Action', async () => {
    await seed();
    await migration.run();
    const row = await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-setting', ownerId: projectId });
    expect(row.code).toBe('HOOK_MIGRATION_CONFIGURATION_ONLY');
    expect(await db.getRepository(HookDefinitionEntity).countBy({ migrationSource: { kind: 'behavior-setting' } as never })).toBe(0);
  });
  it('preserves customized compression prompts and disabled state in the effective Action', async () => {
    await db.query('ALTER TABLE "system_behavior_setting_entity" ADD COLUMN "prompts" text');
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Customized compression' });
    const settingId = randomUUID();
    await db.query('INSERT INTO "system_behavior_setting_entity" ("id", "behaviorKey", "projectId", "enabled", "prompts") VALUES (?, ?, ?, ?, ?)', [
      settingId,
      'context-compression',
      projectId,
      0,
      JSON.stringify({ systemPrompt: 'Keep decisions', taskPrompt: 'Summarize the turn' }),
    ]);
    await migration.run();
    const definition = (await db.getRepository(HookDefinitionEntity).find({ relations: { actions: true } })).find(
      (row) => row.migrationSource?.kind === 'project-compression-default' && row.ownerId === projectId,
    )!;
    expect(definition.enabled).toBe(false);
    expect(definition.actions[0]!.enabled).toBe(false);
    const config = definition.actions[0]!.config as Extract<HookActionEntity['config'], { kind: 'transform' }>;
    expect(encodeCompressionHookSelection(config.config)).toBe(
      JSON.stringify({ kind: 'compression-selected', systemPrompt: 'Keep decisions', taskPrompt: 'Summarize the turn' }),
    );
    expect(await migration.run()).toEqual({ definitions: 0, diagnostics: 0 });
  });
  it('makes an enabled customized compression prompt available to the current executor', async () => {
    await db.query('ALTER TABLE "system_behavior_setting_entity" ADD COLUMN "prompts" text');
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Enabled compression' });
    await db.query('INSERT INTO "system_behavior_setting_entity" ("id", "behaviorKey", "projectId", "enabled", "prompts") VALUES (?, ?, ?, ?, ?)', [
      randomUUID(),
      'context-compression',
      projectId,
      1,
      JSON.stringify({ systemPrompt: 'Preserve exact identifiers', taskPrompt: 'Summarize' }),
    ]);
    await migration.run();
    const definition = (await new HookConfigurationRepository(db).listForOwner('project', projectId)).find(
      (row) => row.migrationSource?.kind === 'project-compression-default',
    )!;
    expect(definition.enabled).toBe(true);
    expect(definition.actions[0]!.enabled).toBe(true);
    const config = definition.actions[0]!.config as Extract<HookActionEntity['config'], { kind: 'transform' }>;
    expect(encodeCompressionHookSelection(config.config)).toContain('Preserve exact identifiers');
  });
  it('records legacy handlers for review instead of creating an unexecutable transform', async () => {
    await seed();
    await migration.run();
    expect(await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-hook-binding', ownerId: projectId })).toMatchObject({
      code: 'HOOK_MIGRATION_HANDLER_REVIEW_REQUIRED',
    });
  });
  it('records source identity for a global Behavior without inventing an owner', async () => {
    await seed();
    await migration.run();
    expect(
      await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-setting', code: 'HOOK_MIGRATION_OWNER_MISSING' }),
    ).toMatchObject({
      code: 'HOOK_MIGRATION_OWNER_MISSING',
      ownerId: null,
    });
  });
  it('records the missing Project identity for an orphan binding', async () => {
    await seed();
    await migration.run();
    expect(
      await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-hook-binding', code: 'HOOK_MIGRATION_PROJECT_MISSING' }),
    ).toMatchObject({
      code: 'HOOK_MIGRATION_PROJECT_MISSING',
    });
  });
  it('diagnoses missing legacy Agent, Engine, and MCP references without creating replacement actions', async () => {
    const settingId = randomUUID();
    const bindingId = randomUUID();
    await db.query('ALTER TABLE "system_behavior_setting_entity" ADD COLUMN "prompts" text');
    await db.query('CREATE TABLE "agent_entity" ("id" varchar PRIMARY KEY, "modelId" varchar)');
    await db.query('CREATE TABLE "model_entity" ("id" varchar PRIMARY KEY)');
    await db.query('CREATE TABLE "mcp_entity" ("id" varchar PRIMARY KEY)');
    await db.query('CREATE TABLE "custom_tool_mcp_binding" ("id" varchar PRIMARY KEY, "mcpId" varchar)');
    await db.query('INSERT INTO "system_behavior_setting_entity" ("id", "behaviorKey", "projectId", "enabled", "prompts") VALUES (?, ?, ?, ?, ?)', [
      settingId,
      'chronicle',
      null,
      1,
      JSON.stringify({ agentId: randomUUID() }),
    ]);
    await db.query('INSERT INTO "agent_entity" ("id", "modelId") VALUES (?, ?)', [randomUUID(), randomUUID()]);
    await db.query('INSERT INTO "custom_tool_mcp_binding" ("id", "mcpId") VALUES (?, ?)', [bindingId, randomUUID()]);
    expect(await migration.run()).toEqual({ definitions: 0, diagnostics: 4 });
    const diagnostics = await db.getRepository(HookMigrationDiagnosticEntity).find();
    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sourceKind: 'behavior-setting', sourceId: `${settingId}:agentId`, code: 'HOOK_MIGRATION_AGENT_MISSING' }),
        expect.objectContaining({ sourceKind: 'agent_entity', code: 'HOOK_MIGRATION_ENGINE_MISSING' }),
        expect.objectContaining({ sourceKind: 'custom_tool_mcp_binding', sourceId: `${bindingId}:mcpId`, code: 'HOOK_MIGRATION_MCP_MISSING' }),
      ]),
    );
    expect(await db.getRepository(HookActionEntity).count()).toBe(0);
    expect(await migration.run()).toEqual({ definitions: 0, diagnostics: 0 });
  });
  it('inventories missing behavior Agency and named MCP handler inputs without retaining secret input', async () => {
    const id = randomUUID();
    await db.query('ALTER TABLE "behavior_hook_binding_entity" ADD COLUMN "behaviorKey" varchar');
    await db.query('ALTER TABLE "behavior_hook_binding_entity" ADD COLUMN "handlers" text');
    await db.query('ALTER TABLE "behavior_hook_binding_entity" ADD COLUMN "matcher" varchar');
    await db.query('CREATE TABLE "agency_entity" ("id" varchar PRIMARY KEY, "behaviorKey" varchar, "projectId" varchar)');
    await db.query('CREATE TABLE "mcp_entity" ("id" varchar PRIMARY KEY, "name" varchar)');
    await db.query('INSERT INTO "mcp_entity" ("id", "name") VALUES (?, ?)', [randomUUID(), 'known']);
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Legacy' });
    await db.query('INSERT INTO "behavior_hook_binding_entity" ("id", "projectId", "behaviorKey", "handlers") VALUES (?, ?, ?, ?)', [
      id,
      projectId,
      'chronicle',
      JSON.stringify([
        { type: 'behavior' },
        { type: 'mcp_tool', server: 'absent', tool: 'secret-tool', input: { token: 'secret-value' } },
        { type: 'mcp_tool', server: 'known', tool: '' },
      ]),
    ]);
    expect(await migration.run()).toEqual({ definitions: 4, diagnostics: 4 });
    const diagnostics = await db.getRepository(HookMigrationDiagnosticEntity).find();
    expect(diagnostics.map((item) => item.code)).toEqual(
      expect.arrayContaining(['HOOK_MIGRATION_AGENCY_MISSING', 'HOOK_MIGRATION_MCP_MISSING', 'HOOK_MIGRATION_TOOL_MISSING']),
    );
    expect(JSON.stringify(diagnostics)).not.toContain('secret');
    expect(await migration.run()).toEqual({ definitions: 0, diagnostics: 0 });
  });
  it('produces an equivalent enabled/disabled effective-plan surface', async () => {
    await seed();
    await migration.run();
    const rows = await db.getRepository(HookDefinitionEntity).find({ where: { ownerId: projectId } });
    expect(
      rows
        .filter((row) => row.migrationSource?.kind === 'project-flag')
        .map((row) => [row.migrationSource!.id.split(':').at(-1), row.enabled])
        .sort(),
    ).toEqual([
      ['injectMemoryContext', false],
      ['useRtk', true],
    ]);
  });
  it('executes the migrated RTK target through the real Hook-backed tool lifecycle', async () => {
    await seed();
    await migration.run();
    const plan = await resolveProjectToolAfterPlan(new HookConfigurationRepository(db), projectId);
    const lifecycle = new ToolHookLifecycleService();
    const result = await lifecycle.execute({
      toolName: 'run_shell',
      toolCallId: 'migrated-rtk',
      authorize: () => undefined,
      emit: () => undefined,
      execute: () => ({ output: 'raw', exitCode: 0, signal: null, timedOut: false }),
      transformResult: (executed) =>
        applyRtkToolOutputTransform({ toolName: 'run_shell', result: executed, plan, transform: (output) => `rtk:${output}` }).then((item) => item.result),
    });
    expect(result.output).toBe('rtk:raw');
    expect(plan.transforms).toEqual(['rtk']);
  });
  it('executes the migrated project-memory target through the scoped retrieval adapter', async () => {
    await seed();
    await migration.run();
    const definition = (await new HookConfigurationRepository(db).listForOwner('project', memoryProjectId)).find((item) =>
      item.migrationSource?.id.endsWith(':injectMemoryContext'),
    )!;
    const config = definition.actions[0].config as any;
    const retrieval = new ScopedRetrievalActions(
      { 'project-memory': { retrieve: async () => [{ id: 'memory-1', contentRef: 'memory://1' }] } },
      { assertAllowed: () => undefined },
    );
    const result = await retrieval.execute({ kind: config.source.id, query: 'prompt', limit: config.limit, userId: randomUUID(), projectId: memoryProjectId });
    expect(result).toMatchObject({
      items: [{ contentRef: 'memory://1', source: { kind: 'project-memory', ownerId: memoryProjectId } }],
      trace: { resultCount: 1 },
    });
  });
  it('is byte-stable and emits no new work on a second run', async () => {
    await seed();
    await migration.run();
    const before = JSON.stringify({
      definitions: await db.getRepository(HookDefinitionEntity).find({ order: { id: 'ASC' } }),
      actions: await db.getRepository(HookActionEntity).find({ order: { id: 'ASC' } }),
      diagnostics: await db.getRepository(HookMigrationDiagnosticEntity).find({ order: { id: 'ASC' } }),
    });
    expect(await migration.run()).toEqual({ definitions: 0, diagnostics: 0 });
    const after = JSON.stringify({
      definitions: await db.getRepository(HookDefinitionEntity).find({ order: { id: 'ASC' } }),
      actions: await db.getRepository(HookActionEntity).find({ order: { id: 'ASC' } }),
      diagnostics: await db.getRepository(HookMigrationDiagnosticEntity).find({ order: { id: 'ASC' } }),
    });
    expect(after).toBe(before);
  });
  it('remains byte-stable when migration resumes after a database restart', async () => {
    await db.destroy();
    const directory = mkdtempSync(join(tmpdir(), 'hook-migration-restart-'));
    const database = join(directory, 'lilka.sqlite');
    const connect = () =>
      new DataSource({
        type: 'sqlite',
        database,
        synchronize: true,
        entities: [ProjectEntity, HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity, HookMigrationDiagnosticEntity],
      }).initialize();
    try {
      db = await connect();
      await db.query('CREATE TABLE "system_behavior_setting_entity" ("id" varchar PRIMARY KEY, "behaviorKey" varchar, "projectId" varchar, "enabled" boolean)');
      await db.query('CREATE TABLE "behavior_hook_binding_entity" ("id" varchar PRIMARY KEY, "projectId" varchar)');
      migration = new LegacyHookStateMigrationSeed(db);
      await seed();
      expect(await migration.run()).toEqual({ definitions: 8, diagnostics: 4 });
      const before = JSON.stringify({
        definitions: await db.getRepository(HookDefinitionEntity).find({ order: { id: 'ASC' } }),
        actions: await db.getRepository(HookActionEntity).find({ order: { id: 'ASC' } }),
        diagnostics: await db.getRepository(HookMigrationDiagnosticEntity).find({ order: { id: 'ASC' } }),
      });
      await db.destroy();
      db = await connect();
      migration = new LegacyHookStateMigrationSeed(db);
      expect(await migration.run()).toEqual({ definitions: 0, diagnostics: 0 });
      const after = JSON.stringify({
        definitions: await db.getRepository(HookDefinitionEntity).find({ order: { id: 'ASC' } }),
        actions: await db.getRepository(HookActionEntity).find({ order: { id: 'ASC' } }),
        diagnostics: await db.getRepository(HookMigrationDiagnosticEntity).find({ order: { id: 'ASC' } }),
      });
      expect(after).toBe(before);
    } finally {
      if (db.isInitialized) await db.destroy();
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it('rolls back all target writes when one target insert fails', async () => {
    await seed();
    await db.query(
      `CREATE TRIGGER fail_second_hook_action BEFORE INSERT ON hook_action_entity WHEN (SELECT COUNT(*) FROM hook_action_entity) >= 1 BEGIN SELECT RAISE(ABORT, 'forced'); END`,
    );
    await expect(migration.run()).rejects.toThrow('forced');
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(0);
  });
});
