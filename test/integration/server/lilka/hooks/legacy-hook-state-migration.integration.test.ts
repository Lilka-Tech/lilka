import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { ScopedRetrievalActions } from '@/server/lilka/hooks/outbound/retrieval/scoped-retrieval-actions';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/outbound/migration/hook-migration-diagnostic.entity';
import { LegacyHookStateMigrationSeed } from '@/server/lilka/hooks/outbound/migration/legacy-hook-state-migration.seed';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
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
      entities: [
        ProjectEntity,
        HookDefinitionEntity,
        HookActionEntity,
        HookReactionDispatchEntity,
        HookMigrationDiagnosticEntity,
        SystemBehaviorSettingEntity,
        BehaviorHookBindingEntity,
      ],
    }).initialize();
    migration = new LegacyHookStateMigrationSeed(db);
  });
  afterEach(() => db.destroy());

  async function seed() {
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Legacy', useRtk: true, injectMemoryContext: false });
    await db.getRepository(ProjectEntity).save({ id: memoryProjectId, name: 'Legacy memory', useRtk: false, injectMemoryContext: true });
    await db
      .getRepository(SystemBehaviorSettingEntity)
      .save({ behaviorKey: 'memory-extraction', projectId, enabled: false, prompts: { prompt: 'custom' }, defaultVersion: 'v7', customized: true });
    await db
      .getRepository(SystemBehaviorSettingEntity)
      .save({ behaviorKey: 'chronicle', projectId: null, enabled: true, prompts: {}, defaultVersion: 'v1', customized: false });
    await db.getRepository(BehaviorHookBindingEntity).save({
      projectId,
      behaviorKey: 'memory-extraction',
      event: 'PostToolUse',
      kind: 'custom',
      nativeKey: null,
      name: 'Extract',
      description: 'custom hook',
      enabled: true,
      matcher: '*.md',
      handlers: [{ type: 'command', command: 'index' }],
      cronExpression: null,
      timezone: null,
      sortOrder: 8,
    });
    await db.getRepository(BehaviorHookBindingEntity).save({
      projectId: randomUUID(),
      behaviorKey: 'chronicle',
      event: 'Cron',
      kind: 'native',
      nativeKey: 'codex.cron',
      name: 'Missing',
      description: '',
      enabled: true,
      matcher: null,
      handlers: [],
      cronExpression: '* * * * *',
      timezone: 'UTC',
      sortOrder: 0,
    });
  }

  it('maps every owned source to a Hook and every orphan to a diagnostic', async () => {
    await seed();
    expect(await migration.run()).toEqual({ definitions: 4, diagnostics: 4 });
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(4);
    expect(await db.getRepository(HookMigrationDiagnosticEntity).count()).toBe(4);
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
    expect(await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-setting', code: 'HOOK_MIGRATION_OWNER_MISSING' })).toMatchObject({
      code: 'HOOK_MIGRATION_OWNER_MISSING',
      ownerId: null,
    });
  });
  it('records the missing Project identity for an orphan binding', async () => {
    await seed();
    await migration.run();
    expect(await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-hook-binding', code: 'HOOK_MIGRATION_PROJECT_MISSING' })).toMatchObject({
      code: 'HOOK_MIGRATION_PROJECT_MISSING',
    });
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
      transformResult: (executed) => applyRtkToolOutputTransform({ toolName: 'run_shell', result: executed, plan, transform: (output) => `rtk:${output}` }).then((item) => item.result),
    });
    expect(result.output).toBe('rtk:raw');
    expect(plan.transforms).toEqual(['rtk']);
  });
  it('executes the migrated project-memory target through the scoped retrieval adapter', async () => {
    await seed();
    await migration.run();
    const definition = (await new HookConfigurationRepository(db).listForOwner('project', memoryProjectId)).find(
      (item) => item.migrationSource?.id.endsWith(':injectMemoryContext'),
    )!;
    const config = definition.actions[0].config as any;
    const retrieval = new ScopedRetrievalActions(
      { 'project-memory': { retrieve: async () => [{ id: 'memory-1', contentRef: 'memory://1' }] } },
      { assertAllowed: () => undefined },
    );
    const result = await retrieval.execute({ kind: config.source.id, query: 'prompt', limit: config.limit, userId: randomUUID(), projectId: memoryProjectId });
    expect(result).toMatchObject({ items: [{ contentRef: 'memory://1', source: { kind: 'project-memory', ownerId: memoryProjectId } }], trace: { resultCount: 1 } });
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
  it('rolls back all target writes when one target insert fails', async () => {
    await seed();
    await db.query(
      `CREATE TRIGGER fail_second_hook_action BEFORE INSERT ON hook_action_entity WHEN (SELECT COUNT(*) FROM hook_action_entity) >= 1 BEGIN SELECT RAISE(ABORT, 'forced'); END`,
    );
    await expect(migration.run()).rejects.toThrow('forced');
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(0);
  });
});
