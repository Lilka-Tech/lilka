import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { HookActionEntity } from '../../domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '../../domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from '../../domain/entities/hook-migration-diagnostic.entity';

type LegacyBehaviorSetting = { id: string; behaviorKey: string; projectId: string | null; enabled: boolean };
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
      enabled: setting?.enabled ?? true,
      order: 100,
      boundary: 'context',
      phase: 'before',
      actionKind: 'transform',
      referenceId: 'compression',
      config: {},
      condition: { op: 'eq', path: 'operation.kind', value: 'compression' },
    });
    await manager.query('INSERT OR IGNORE INTO "hook_migration_marker" ("identity") VALUES (?)', [identity]);
    return created;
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
    return (await manager.query('SELECT "id", "behaviorKey", "projectId", "enabled" FROM "system_behavior_setting_entity"')) as LegacyBehaviorSetting[];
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

  private async diagnostic(manager: EntityManager, sourceKind: string, sourceId: string, code: string, ownerId: string | null) {
    const repository = manager.getRepository(HookMigrationDiagnosticEntity);
    if (await repository.exist({ where: { sourceKind, sourceId } })) return 0;
    await repository.save({ sourceKind, sourceId, code, ownerId });
    return 1;
  }
}
