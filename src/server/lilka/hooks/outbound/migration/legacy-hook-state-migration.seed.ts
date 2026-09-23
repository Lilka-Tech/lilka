import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { HookActionEntity } from '../../domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '../../domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from '../../domain/entities/hook-migration-diagnostic.entity';

type LegacyBehaviorSetting = { id: string; behaviorKey: string; projectId: string | null; enabled: boolean; prompts?: string };
type LegacyBehaviorBinding = { id: string; projectId: string };

export const LEGACY_HOOK_STATE_MIGRATION_ID = '202609220001-hook-action-runtime';

@Injectable()
export class LegacyHookStateMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit() {
    await this.run();
  }

  async run() {
    await this.ensureTargetSchema();
    return this.dataSource.transaction(async (manager) => {
      const existing = await manager.getRepository(HookDefinitionEntity).find();
      const migrated = new Set(existing.flatMap((row) => (row.migrationSource ? [`${row.migrationSource.kind}:${row.migrationSource.id}`] : [])));
      let definitions = 0;
      let diagnostics = 0;
      const settings = await this.readLegacySettings(manager);
      for (const project of await manager.getRepository(ProjectEntity).find()) {
        definitions += await this.ensureProjectFlag(manager, migrated, project, 'useRtk', project.useRtk, 'tool', 'after', 'transform', 'rtk');
        definitions += await this.ensureProjectFlag(
          manager,
          migrated,
          project,
          'injectMemoryContext',
          project.injectMemoryContext,
          'context',
          'before',
          'retrieval',
          'project-memory',
        );
        definitions += await this.ensureProjectCompression(manager, migrated, project, settings);
        definitions += await this.ensureProjectInstructions(manager, migrated, project);
      }
      for (const setting of settings) {
        if (!setting.projectId) {
          diagnostics += await this.diagnostic(manager, 'behavior-setting', setting.id, 'HOOK_MIGRATION_OWNER_MISSING', null);
          continue;
        }
        diagnostics += await this.diagnostic(manager, 'behavior-setting', setting.id, 'HOOK_MIGRATION_CONFIGURATION_ONLY', setting.projectId);
      }
      for (const binding of await this.readLegacyBindings(manager)) {
        if (!this.dataSource.hasMetadata(ProjectEntity) || !(await manager.getRepository(ProjectEntity).exist({ where: { id: binding.projectId } }))) {
          diagnostics += await this.diagnostic(manager, 'behavior-hook-binding', binding.id, 'HOOK_MIGRATION_PROJECT_MISSING', binding.projectId);
          continue;
        }
        diagnostics += await this.diagnostic(manager, 'behavior-hook-binding', binding.id, 'HOOK_MIGRATION_HANDLER_REVIEW_REQUIRED', binding.projectId);
      }
      diagnostics += await this.inventoryRemovedAgentColumns(manager);
      diagnostics += await this.inventoryMissingReferences(manager);
      return { definitions, diagnostics };
    });
  }

  async ensureUserMemory(ownerId: string): Promise<void> {
    await this.ensureTargetSchema();
    await this.dataSource.transaction(async (manager) => {
      const identity = `user-memory:${ownerId}`;
      const marker = await manager.query('SELECT "identity" FROM "hook_migration_marker" WHERE "identity" = ?', [identity]);
      if (marker.length) return;
      const existing = await manager
        .getRepository(HookDefinitionEntity)
        .findOneBy({ ownerType: 'user', ownerId, boundary: 'context', phase: 'before', migrationSource: { kind: 'user-memory-default', id: ownerId } });
      if (!existing) {
        await this.ensureDefinition(manager, new Set(), {
          sourceKind: 'user-memory-default',
          sourceId: ownerId,
          ownerType: 'user',
          ownerId,
          enabled: true,
          order: 0,
          boundary: 'context',
          phase: 'before',
          actionKind: 'retrieval',
          referenceId: 'user-memory',
          config: {},
        });
      }
      await manager.query('INSERT OR IGNORE INTO "hook_migration_marker" ("identity") VALUES (?)', [identity]);
    });
  }

  async ensureProjectDefaults(projectId: string): Promise<void> {
    await this.ensureTargetSchema();
    await this.dataSource.transaction(async (manager) => {
      const project = await manager.getRepository(ProjectEntity).findOneBy({ id: projectId });
      if (!project) return;
      const existing = await manager.getRepository(HookDefinitionEntity).find();
      const migrated = new Set(existing.flatMap((row) => (row.migrationSource ? [`${row.migrationSource.kind}:${row.migrationSource.id}`] : [])));
      const settings = await this.readLegacySettings(manager);
      await this.ensureProjectCompression(manager, migrated, project, settings);
      await this.ensureProjectInstructions(manager, migrated, project);
    });
  }

  private async ensureProjectCompression(
    manager: EntityManager,
    migrated: Set<string>,
    project: ProjectEntity,
    settings: LegacyBehaviorSetting[],
  ): Promise<number> {
    const identity = `project-compression:${project.id}`;
    const marker = await manager.query('SELECT "identity" FROM "hook_migration_marker" WHERE "identity" = ?', [identity]);
    if (marker.length) return 0;
    const setting = settings.find((row) => row.behaviorKey === 'context-compression' && row.projectId === project.id);
    const created = await this.ensureDefinition(manager, migrated, {
      sourceKind: 'project-compression-default',
      sourceId: project.id,
      ownerId: project.id,
      enabled: setting ? Boolean(setting.enabled) : true,
      order: 100,
      boundary: 'context',
      phase: 'before',
      actionKind: 'transform',
      referenceId: 'compression',
      config: this.compressionConfig(setting),
      condition: { op: 'eq', path: 'operation.kind', value: 'compression' },
    });
    await manager.query('INSERT OR IGNORE INTO "hook_migration_marker" ("identity") VALUES (?)', [identity]);
    return created;
  }

  private compressionConfig(setting?: LegacyBehaviorSetting): Record<string, unknown> {
    if (!setting?.prompts) return {};
    const prompts = this.parseJson(setting.prompts);
    if (!prompts || typeof prompts !== 'object' || Array.isArray(prompts)) return {};
    const fields = prompts as Record<string, unknown>;
    const systemPrompt = ['systemPrompt', 'prompt', 'conversation', 'preflight', 'toolCalls'].map((key) => fields[key]).find((value) => value != null);
    return {
      ...(typeof systemPrompt === 'string' ? { systemPrompt } : {}),
      ...(typeof fields.taskPrompt === 'string' ? { taskPrompt: fields.taskPrompt } : {}),
    };
  }

  private parseJson(value: string): unknown {
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  }

  private async ensureProjectInstructions(manager: EntityManager, migrated: Set<string>, project: ProjectEntity): Promise<number> {
    const identity = `project-instructions:${project.id}`;
    const marker = await manager.query('SELECT "identity" FROM "hook_migration_marker" WHERE "identity" = ?', [identity]);
    if (marker.length) return 0;
    const created = await this.ensureDefinition(manager, migrated, {
      sourceKind: 'project-instructions-default',
      sourceId: project.id,
      ownerId: project.id,
      enabled: true,
      order: 10,
      boundary: 'context',
      phase: 'before',
      actionKind: 'retrieval',
      referenceId: 'agents-md',
      config: {},
      condition: { op: 'eq', path: 'operation.kind', value: 'assembly' },
    });
    await manager.query('INSERT OR IGNORE INTO "hook_migration_marker" ("identity") VALUES (?)', [identity]);
    return created;
  }

  private async ensureTargetSchema() {
    await this.dataSource.query('CREATE TABLE IF NOT EXISTS "hook_migration_marker" ("identity" varchar PRIMARY KEY NOT NULL)');
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_definition_entity" ("id" varchar PRIMARY KEY NOT NULL, "ownerType" varchar NOT NULL, "ownerId" varchar NOT NULL, "boundary" varchar NOT NULL, "phase" varchar NOT NULL, "resolution" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "revision" integer NOT NULL DEFAULT (1), "migrationSource" text, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`,
    );
    await this.dataSource.query(
      `CREATE INDEX IF NOT EXISTS "IDX_hook_definition_scope_event" ON "hook_definition_entity" ("ownerType", "ownerId", "boundary", "phase", "resolution", "order")`,
    );
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_action_entity" ("id" varchar PRIMARY KEY NOT NULL, "hookDefinitionId" varchar NOT NULL, "kind" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "config" text NOT NULL, "failurePolicy" text NOT NULL, "revision" integer NOT NULL DEFAULT (1), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')), FOREIGN KEY ("hookDefinitionId") REFERENCES "hook_definition_entity" ("id") ON DELETE CASCADE)`,
    );
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS "IDX_hook_action_order" ON "hook_action_entity" ("hookDefinitionId", "order", "id")`);
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_migration_diagnostic_entity" ("id" varchar PRIMARY KEY NOT NULL, "sourceKind" varchar NOT NULL, "sourceId" varchar NOT NULL, "code" varchar NOT NULL, "ownerId" varchar)`,
    );
    await this.dataSource.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_hook_migration_diagnostic_source" ON "hook_migration_diagnostic_entity" ("sourceKind", "sourceId")`,
    );
  }

  private async ensureProjectFlag(
    manager: EntityManager,
    migrated: Set<string>,
    project: ProjectEntity,
    sourceId: string,
    enabled: boolean,
    boundary: 'tool' | 'context',
    phase: 'before' | 'after',
    actionKind: 'transform' | 'retrieval',
    referenceId: string,
  ) {
    return this.ensureDefinition(manager, migrated, {
      sourceKind: 'project-flag',
      sourceId: `${project.id}:${sourceId}`,
      ownerId: project.id,
      enabled,
      order: 0,
      boundary,
      phase,
      actionKind,
      referenceId,
      config: { sourceField: sourceId },
    });
  }

  private async ensureDefinition(
    manager: EntityManager,
    migrated: Set<string>,
    input: {
      sourceKind: string;
      sourceId: string;
      ownerType?: 'user' | 'project';
      ownerId: string;
      enabled: boolean;
      order: number;
      boundary: 'run' | 'turn' | 'context' | 'model' | 'tool';
      phase: 'before' | 'after' | 'error' | 'cancel';
      actionKind: 'transform' | 'retrieval';
      referenceId: string;
      config: Record<string, unknown>;
      condition?: { op: 'eq'; path: 'operation.kind'; value: string };
    },
  ) {
    const identity = `${input.sourceKind}:${input.sourceId}`;
    if (migrated.has(identity)) return 0;
    const definition = await manager.getRepository(HookDefinitionEntity).save({
      ownerType: input.ownerType ?? 'project',
      ownerId: input.ownerId,
      boundary: input.boundary,
      phase: input.phase,
      resolution: 'compose',
      enabled: input.enabled,
      order: input.order,
      condition: input.condition ?? null,
      revision: 1,
      migrationSource: { kind: input.sourceKind, id: input.sourceId },
    });
    const actionId = randomUUID();
    await manager.getRepository(HookActionEntity).save({
      hookDefinitionId: definition.id,
      kind: input.actionKind,
      enabled: input.enabled,
      order: 0,
      condition: null,
      revision: 1,
      config: {
        id: actionId,
        kind: input.actionKind,
        enabled: input.enabled,
        order: 0,
        condition: null,
        ...(input.actionKind === 'transform'
          ? { transform: { type: 'transform', id: input.referenceId }, config: input.config }
          : { source: { type: 'retrieval', id: input.referenceId }, queryTemplate: '{{prompt}}', limit: 8 }),
      },
      failurePolicy: { kind: 'continue' },
    } as never);
    migrated.add(identity);
    return 1;
  }

  private async hasLegacyColumns(manager: EntityManager, table: string, required: string[]): Promise<boolean> {
    const rows = (await manager.query('SELECT name FROM sqlite_master WHERE type = ? AND name = ?', ['table', table])) as Array<{ name: string }>;
    if (!rows.length) return false;
    // Table names are fixed migration constants, never values supplied by callers.
    const columns = new Set(((await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((row) => row.name));
    return required.every((column) => columns.has(column));
  }

  private async readLegacySettings(manager: EntityManager): Promise<LegacyBehaviorSetting[]> {
    if (!(await this.hasLegacyColumns(manager, 'system_behavior_setting_entity', ['id', 'behaviorKey', 'projectId', 'enabled']))) return [];
    const hasPrompts = await this.hasLegacyColumns(manager, 'system_behavior_setting_entity', ['prompts']);
    return (await manager.query(
      `SELECT "id", "behaviorKey", "projectId", "enabled"${hasPrompts ? ', "prompts"' : ''} FROM "system_behavior_setting_entity"`,
    )) as LegacyBehaviorSetting[];
  }

  private async readLegacyBindings(manager: EntityManager): Promise<LegacyBehaviorBinding[]> {
    if (!(await this.hasLegacyColumns(manager, 'behavior_hook_binding_entity', ['id', 'projectId']))) return [];
    return (await manager.query('SELECT "id", "projectId" FROM "behavior_hook_binding_entity"')) as LegacyBehaviorBinding[];
  }

  private async inventoryRemovedAgentColumns(manager: EntityManager) {
    const tables = (await manager.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='agent_entity'`)) as Array<{ name: string }>;
    if (!tables.length) return 0;
    const columns = new Set(((await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>).map((row) => row.name));
    let count = 0;
    for (const column of ['cognitiveStrategy', 'systemOneStrategy', 'systemTwoStrategy']) {
      if (!columns.has(column)) continue;
      const rows = (await manager.query(`SELECT id, "${column}" AS value FROM "agent_entity" WHERE "${column}" IS NOT NULL`)) as Array<{
        id: string;
        value: string;
      }>;
      for (const row of rows) count += await this.diagnostic(manager, 'agent-field', `${row.id}:${column}`, 'HOOK_MIGRATION_REMOVED_AGENT_FIELD', row.id);
    }
    return count;
  }

  private async inventoryMissingReferences(manager: EntityManager): Promise<number> {
    return (
      (await this.inventoryMissingForeignKeys(manager)) +
      (await this.inventoryMissingPromptReferences(manager)) +
      (await this.inventoryMissingBindingReferences(manager))
    );
  }

  private async inventoryMissingForeignKeys(manager: EntityManager): Promise<number> {
    let count = 0;
    const references = [
      { table: 'agent_entity', column: 'modelId', target: 'model_entity', kind: 'ENGINE' },
      { table: 'custom_tool_mcp_binding', column: 'mcpId', target: 'mcp_entity', kind: 'MCP' },
    ] as const;
    for (const ref of references) {
      if (!(await this.hasLegacyColumns(manager, ref.table, ['id', ref.column]))) continue;
      if (!(await this.hasLegacyColumns(manager, ref.target, ['id']))) continue;
      const rows = (await manager.query(
        `SELECT source."id" AS id FROM "${ref.table}" source LEFT JOIN "${ref.target}" target ON target."id" = source."${ref.column}" WHERE source."${ref.column}" IS NOT NULL AND target."id" IS NULL`,
      )) as Array<{ id: string }>;
      for (const row of rows) {
        count += await this.diagnostic(manager, ref.table, `${row.id}:${ref.column}`, `HOOK_MIGRATION_${ref.kind}_MISSING`, null);
      }
    }
    return count;
  }

  private async inventoryMissingPromptReferences(manager: EntityManager): Promise<number> {
    if (!(await this.hasLegacyColumns(manager, 'system_behavior_setting_entity', ['id', 'prompts']))) return 0;
    const rows = (await manager.query('SELECT "id", "prompts" FROM "system_behavior_setting_entity"')) as Array<{ id: string; prompts: string }>;
    let count = 0;
    for (const row of rows) count += await this.inventoryPromptRow(manager, row);
    return count;
  }

  private async inventoryPromptRow(manager: EntityManager, row: { id: string; prompts: string }): Promise<number> {
    const prompts = this.parseJson(row.prompts);
    if (!prompts || typeof prompts !== 'object' || Array.isArray(prompts)) return 0;
    let count = 0;
    for (const [field, target, kind] of [
      ['agentId', 'agent_entity', 'AGENT'],
      ['modelId', 'model_entity', 'ENGINE'],
    ] as const) {
      const id = (prompts as Record<string, unknown>)[field];
      if (typeof id !== 'string' || !id || !(await this.hasLegacyColumns(manager, target, ['id']))) continue;
      const found = await manager.query(`SELECT "id" FROM "${target}" WHERE "id" = ? LIMIT 1`, [id]);
      if (!found.length) count += await this.diagnostic(manager, 'behavior-setting', `${row.id}:${field}`, `HOOK_MIGRATION_${kind}_MISSING`, null);
    }
    return count;
  }

  private async inventoryMissingBindingReferences(manager: EntityManager): Promise<number> {
    let count = 0;
    if (await this.hasLegacyColumns(manager, 'behavior_hook_binding_entity', ['id', 'projectId', 'behaviorKey', 'handlers', 'matcher'])) {
      const rows = (await manager.query('SELECT "id", "projectId", "behaviorKey", "handlers", "matcher" FROM "behavior_hook_binding_entity"')) as Array<{
        id: string;
        projectId: string;
        behaviorKey: string;
        handlers: string;
        matcher: string | null;
      }>;
      for (const row of rows) {
        count += await this.inventoryBindingMatcher(manager, row);
        const handlers = this.parseJson(row.handlers);
        if (!Array.isArray(handlers)) continue;
        for (const [index, handler] of handlers.entries()) {
          count += await this.inventoryBindingHandler(manager, row, handler, index);
        }
      }
    }
    return count;
  }

  private async inventoryBindingMatcher(manager: EntityManager, row: { id: string; projectId: string; matcher: string | null }): Promise<number> {
    const agentId = row.matcher?.startsWith('agent:') ? row.matcher.slice(6).trim() : null;
    if (!agentId || !(await this.hasLegacyColumns(manager, 'agent_entity', ['id']))) return 0;
    const found = await manager.query('SELECT "id" FROM "agent_entity" WHERE "id" = ? LIMIT 1', [agentId]);
    return found.length ? 0 : this.diagnostic(manager, 'behavior-hook-binding', `${row.id}:matcher`, 'HOOK_MIGRATION_AGENT_MISSING', row.projectId);
  }

  private async inventoryBindingHandler(
    manager: EntityManager,
    row: { id: string; projectId: string; behaviorKey: string },
    handler: Record<string, unknown>,
    index: number,
  ): Promise<number> {
    if (handler.type === 'behavior') return this.inventoryAgencyHandler(manager, row, index);
    if (handler.type === 'mcp_tool') return this.inventoryMcpHandler(manager, row, handler, index);
    return 0;
  }

  private async inventoryAgencyHandler(manager: EntityManager, row: { id: string; projectId: string; behaviorKey: string }, index: number): Promise<number> {
    if (!(await this.hasLegacyColumns(manager, 'agency_entity', ['id', 'behaviorKey', 'projectId']))) return 0;
    const found = await manager.query('SELECT "id" FROM "agency_entity" WHERE "behaviorKey" = ? AND "projectId" = ? LIMIT 1', [row.behaviorKey, row.projectId]);
    return found.length
      ? 0
      : this.diagnostic(manager, 'behavior-hook-binding', `${row.id}:handlers:${index}:agency`, 'HOOK_MIGRATION_AGENCY_MISSING', row.projectId);
  }

  private async inventoryMcpHandler(
    manager: EntityManager,
    row: { id: string; projectId: string },
    handler: Record<string, unknown>,
    index: number,
  ): Promise<number> {
    if (!(await this.hasLegacyColumns(manager, 'mcp_entity', ['id', 'name']))) return 0;
    const server = typeof handler.server === 'string' ? handler.server.trim() : '';
    const mcp = server ? ((await manager.query('SELECT "id" FROM "mcp_entity" WHERE "name" = ? LIMIT 1', [server])) as Array<{ id: string }>) : [];
    if (!mcp.length)
      return this.diagnostic(manager, 'behavior-hook-binding', `${row.id}:handlers:${index}:server`, 'HOOK_MIGRATION_MCP_MISSING', row.projectId);
    const tool = typeof handler.tool === 'string' ? handler.tool.trim() : '';
    return tool ? 0 : this.diagnostic(manager, 'behavior-hook-binding', `${row.id}:handlers:${index}:tool`, 'HOOK_MIGRATION_TOOL_MISSING', row.projectId);
  }

  private async diagnostic(manager: EntityManager, sourceKind: string, sourceId: string, code: string, ownerId: string | null) {
    const repository = manager.getRepository(HookMigrationDiagnosticEntity);
    if (await repository.exist({ where: { sourceKind, sourceId } })) return 0;
    await repository.save({ sourceKind, sourceId, code, ownerId });
    return 1;
  }
}
