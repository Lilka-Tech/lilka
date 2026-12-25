import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';

const BACKGROUND_LLM_HOOK_KINDS = [
  'lilkagent-memory-extraction-project-v2',
  'lilkagent-memory-extraction-user-v2',
  'lilkagent-tool-failure-default',
  'lilkagent-conversation-title-v2',
  'lilkagent-conversation-improvement-v2',
  'lilkagent-user-improvement-default',
];

describe('1.9 — ProjectHookDefaultsService LILKA_DISABLE_DEFAULT_HOOKS', () => {
  const databases: DataSource[] = [];
  const originalDisable = process.env.LILKA_DISABLE_DEFAULT_HOOKS;

  afterEach(async () => {
    if (originalDisable === undefined) delete process.env.LILKA_DISABLE_DEFAULT_HOOKS;
    else process.env.LILKA_DISABLE_DEFAULT_HOOKS = originalDisable;
    for (const db of databases.splice(0)) {
      if (db.isInitialized) await db.destroy();
    }
  });

  async function createDb() {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [HookDefinitionEntity, HookActionEntity],
      synchronize: true,
    }).initialize();
    databases.push(db);
    return db;
  }

  it('seeds all default hooks including background LLM hooks when LILKA_DISABLE_DEFAULT_HOOKS is unset', async () => {
    delete process.env.LILKA_DISABLE_DEFAULT_HOOKS;
    const db = await createDb();
    const service = new ProjectHookDefaultsService(db);

    await service.ensureForLilkagent('agent-project', 'project-1');

    const definitions = await db.getRepository(HookDefinitionEntity).find({ where: { ownerId: 'agent-project' } });
    const kinds = new Set(definitions.map((d) => d.migrationSource?.kind));
    for (const kind of BACKGROUND_LLM_HOOK_KINDS) {
      expect(kinds.has(kind)).toBe(true);
    }
    expect(kinds.has('lilkagent-instructions-default')).toBe(true);
    expect(kinds.has('lilkagent-compression-default')).toBe(true);
  });

  it('skips seeding default background LLM hooks while retaining retrieval & compression hooks when LILKA_DISABLE_DEFAULT_HOOKS=true', async () => {
    process.env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
    const db = await createDb();
    const service = new ProjectHookDefaultsService(db);

    await service.ensureForLilkagent('agent-project', 'project-1');
    await service.ensureForGlobalLilkagent('agent-global');

    const projectDefs = await db.getRepository(HookDefinitionEntity).find({ where: { ownerId: 'agent-project' } });
    const projectKinds = new Set(projectDefs.map((d) => d.migrationSource?.kind));
    for (const kind of BACKGROUND_LLM_HOOK_KINDS) {
      expect(projectKinds.has(kind)).toBe(false);
    }
    expect(projectKinds.has('lilkagent-knowledge-default')).toBe(true);
    expect(projectKinds.has('lilkagent-chronicles-retrieval-default')).toBe(true);
    expect(projectKinds.has('lilkagent-instructions-default')).toBe(true);
    expect(projectKinds.has('lilkagent-compression-default')).toBe(true);
    expect(projectKinds.has('lilkagent-compression-limit-default')).toBe(true);

    const globalDefs = await db.getRepository(HookDefinitionEntity).find({ where: { ownerId: 'agent-global' } });
    const globalKinds = new Set(globalDefs.map((d) => d.migrationSource?.kind));
    expect(globalKinds.has('lilkagent-memory-extraction-user-v2')).toBe(false);
    expect(globalKinds.has('lilkagent-conversation-title-v2')).toBe(false);
    expect(globalKinds.has('lilkagent-user-improvement-default')).toBe(false);
    expect(globalKinds.has('lilkagent-compression-default')).toBe(true);
    expect(globalKinds.has('lilkagent-compression-limit-default')).toBe(true);
  });

  it('disables previously seeded background LLM defaults while keeping custom hooks enabled when LILKA_DISABLE_DEFAULT_HOOKS=true', async () => {
    delete process.env.LILKA_DISABLE_DEFAULT_HOOKS;
    const db = await createDb();
    const service = new ProjectHookDefaultsService(db);

    await service.ensureForLilkagent('agent-existing', 'project-1');

    const customHook = await db.getRepository(HookDefinitionEntity).save({
      ownerType: 'agent',
      ownerId: 'agent-existing',
      event: 'session_end',
      resolution: 'compose',
      enabled: true,
      order: 1,
      condition: null,
      revision: 1,
      migrationSource: null,
    });

    process.env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
    await service.ensureForLilkagent('agent-existing', 'project-1');

    const defs = await db.getRepository(HookDefinitionEntity).find({ where: { ownerId: 'agent-existing' } });
    for (const def of defs) {
      const kind = def.migrationSource?.kind;
      if (kind && BACKGROUND_LLM_HOOK_KINDS.includes(kind)) {
        expect(def.enabled).toBe(false);
        const actions = await db.getRepository(HookActionEntity).find({ where: { hookDefinitionId: def.id } });
        expect(actions.every((action) => action.enabled === false)).toBe(true);
      } else {
        expect(def.enabled).toBe(true);
      }
    }
    expect(defs.find((def) => def.id === customHook.id)?.enabled).toBe(true);
  });

  it('never auto-seeds lilkagent-rtk-tool-default even when rtk_filter_text exists in tools table', async () => {
    delete process.env.LILKA_DISABLE_DEFAULT_HOOKS;
    const db = await createDb();
    await db.query('CREATE TABLE IF NOT EXISTS "tools" ("id" varchar PRIMARY KEY NOT NULL, "name" varchar NOT NULL)');
    await db.query('INSERT INTO "tools" ("id", "name") VALUES (?, ?)', ['tool-rtk-1', 'rtk_filter_text']);
    const service = new ProjectHookDefaultsService(db);

    await service.ensureForLilkagent('agent-project', 'project-1');

    const defs = await db.getRepository(HookDefinitionEntity).find({ where: { ownerId: 'agent-project' } });
    expect(defs.some((def) => def.migrationSource?.kind === 'lilkagent-rtk-tool-default')).toBe(false);
  });

  it('deactivates previously seeded lilkagent-rtk-tool-default rows and actions while leaving user custom hooks intact', async () => {
    delete process.env.LILKA_DISABLE_DEFAULT_HOOKS;
    const db = await createDb();
    const legacyDef = await db.getRepository(HookDefinitionEntity).save({
      ownerType: 'agent',
      ownerId: 'agent-legacy',
      event: 'tool_calling_after',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: { op: 'eq', path: 'tool.name', value: 'run_shell' },
      revision: 1,
      migrationSource: { kind: 'lilkagent-rtk-tool-default', id: 'agent-legacy' },
    });
    const legacyAction = await db.getRepository(HookActionEntity).save({
      hookDefinitionId: legacyDef.id,
      kind: 'tool',
      enabled: true,
      order: 0,
      condition: null,
      revision: 1,
      config: {
        id: 'act-1',
        kind: 'tool',
        enabled: true,
        order: 0,
        condition: null,
        tool: { type: 'tool', id: 'tool-rtk-1' },
        inputTemplate: '{"text":"{{tool.output}}"}',
      },
      failurePolicy: { kind: 'continue' },
    } as never);
    const customUserRtk = await db.getRepository(HookDefinitionEntity).save({
      ownerType: 'agent',
      ownerId: 'agent-legacy',
      event: 'tool_calling_after',
      resolution: 'compose',
      enabled: true,
      order: 1,
      condition: { op: 'eq', path: 'tool.name', value: 'run_shell' },
      revision: 1,
      migrationSource: null,
    });

    const service = new ProjectHookDefaultsService(db);
    await service.ensureForLilkagent('agent-legacy', 'project-1');

    const updatedDef = await db.getRepository(HookDefinitionEntity).findOneByOrFail({ id: legacyDef.id });
    const updatedAction = await db.getRepository(HookActionEntity).findOneByOrFail({ id: legacyAction.id });
    const updatedCustom = await db.getRepository(HookDefinitionEntity).findOneByOrFail({ id: customUserRtk.id });

    expect(updatedDef.enabled).toBe(false);
    expect(updatedAction.enabled).toBe(false);
    expect(updatedCustom.enabled).toBe(true);
  });
});
