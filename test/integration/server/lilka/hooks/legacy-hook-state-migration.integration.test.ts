import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/outbound/migration/hook-migration-diagnostic.entity';
import { LegacyHookStateMigrationSeed } from '@/server/lilka/hooks/outbound/migration/legacy-hook-state-migration.seed';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';

describe('legacy Hook state migration', () => {
  let db: DataSource;
  let migration: LegacyHookStateMigrationSeed;
  const projectId = randomUUID();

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
    expect(await migration.run()).toEqual({ definitions: 4, diagnostics: 2 });
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(4);
    expect(await db.getRepository(HookMigrationDiagnosticEntity).count()).toBe(2);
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
  it('preserves customized Behavior prompts and disabled state', async () => {
    await seed();
    await migration.run();
    const row = (await db.getRepository(HookDefinitionEntity).find({ relations: { actions: true } })).find(
      (item) => item.migrationSource?.kind === 'behavior-setting',
    )!;
    expect(row.enabled).toBe(false);
    expect((row.actions[0]!.config as any).config).toMatchObject({ prompts: { prompt: 'custom' }, customized: true, defaultVersion: 'v7' });
  });
  it('maps binding event, ordering, handlers, and matcher', async () => {
    await seed();
    await migration.run();
    const row = (await db.getRepository(HookDefinitionEntity).find({ relations: { actions: true } })).find(
      (item) => item.migrationSource?.kind === 'behavior-hook-binding',
    )!;
    expect(row).toMatchObject({ boundary: 'tool', phase: 'after', order: 8, enabled: true });
    expect((row.actions[0]!.config as any).config).toMatchObject({ matcher: '*.md', handlers: [{ type: 'command', command: 'index' }] });
  });
  it('records source identity for a global Behavior without inventing an owner', async () => {
    await seed();
    await migration.run();
    expect(await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-setting' })).toMatchObject({
      code: 'HOOK_MIGRATION_OWNER_MISSING',
      ownerId: null,
    });
  });
  it('records the missing Project identity for an orphan binding', async () => {
    await seed();
    await migration.run();
    expect(await db.getRepository(HookMigrationDiagnosticEntity).findOneByOrFail({ sourceKind: 'behavior-hook-binding' })).toMatchObject({
      code: 'HOOK_MIGRATION_PROJECT_MISSING',
    });
  });
  it('produces an equivalent enabled/disabled effective-plan surface', async () => {
    await seed();
    await migration.run();
    const rows = await db.getRepository(HookDefinitionEntity).find();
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
