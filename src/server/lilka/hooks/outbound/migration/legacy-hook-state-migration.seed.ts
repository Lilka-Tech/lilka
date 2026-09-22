import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { HookActionEntity } from '../../domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '../../domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from './hook-migration-diagnostic.entity';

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
      for (const project of await manager.getRepository(ProjectEntity).find()) {
        definitions += await this.ensureProjectFlag(manager, migrated, project, 'useRtk', project.useRtk, 'tool', 'after', 'rtk');
        definitions += await this.ensureProjectFlag(
          manager,
          migrated,
          project,
          'injectMemoryContext',
          project.injectMemoryContext,
          'context',
          'before',
          'project-memory',
        );
      }
      for (const setting of await manager.getRepository(SystemBehaviorSettingEntity).find()) {
        if (!setting.projectId) {
          diagnostics += await this.diagnostic(manager, 'behavior-setting', setting.id, 'HOOK_MIGRATION_OWNER_MISSING', null);
          continue;
        }
        definitions += await this.ensureDefinition(manager, migrated, {
          sourceKind: 'behavior-setting',
          sourceId: setting.id,
          ownerId: setting.projectId,
          enabled: setting.enabled,
          order: 0,
          boundary: 'turn',
          phase: 'after',
          transformId: `behavior:${setting.behaviorKey}`,
          config: { behaviorKey: setting.behaviorKey, prompts: setting.prompts, customized: setting.customized, defaultVersion: setting.defaultVersion },
        });
      }
      for (const binding of await manager.getRepository(BehaviorHookBindingEntity).find()) {
        if (!(await manager.getRepository(ProjectEntity).exist({ where: { id: binding.projectId } }))) {
          diagnostics += await this.diagnostic(manager, 'behavior-hook-binding', binding.id, 'HOOK_MIGRATION_PROJECT_MISSING', binding.projectId);
          continue;
        }
        const event = legacyEvent(binding.event);
        definitions += await this.ensureDefinition(manager, migrated, {
          sourceKind: 'behavior-hook-binding',
          sourceId: binding.id,
          ownerId: binding.projectId,
          enabled: binding.enabled,
          order: binding.sortOrder,
          boundary: event.boundary,
          phase: event.phase,
          transformId: `behavior-hook:${binding.behaviorKey}:${binding.nativeKey ?? binding.name}`,
          config: {
            behaviorKey: binding.behaviorKey,
            kind: binding.kind,
            name: binding.name,
            description: binding.description,
            matcher: binding.matcher,
            handlers: binding.handlers,
            cronExpression: binding.cronExpression,
            timezone: binding.timezone,
          },
        });
      }
      diagnostics += await this.inventoryRemovedAgentColumns(manager);
      return { definitions, diagnostics };
    });
  }

  private async ensureTargetSchema() {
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
    transformId: string,
  ) {
    return this.ensureDefinition(manager, migrated, {
      sourceKind: 'project-flag',
      sourceId: `${project.id}:${sourceId}`,
      ownerId: project.id,
      enabled,
      order: 0,
      boundary,
      phase,
      transformId,
      config: { sourceField: sourceId },
    });
  }

  private async ensureDefinition(
    manager: EntityManager,
    migrated: Set<string>,
    input: {
      sourceKind: string;
      sourceId: string;
      ownerId: string;
      enabled: boolean;
      order: number;
      boundary: 'run' | 'turn' | 'context' | 'model' | 'tool';
      phase: 'before' | 'after' | 'error' | 'cancel';
      transformId: string;
      config: Record<string, unknown>;
    },
  ) {
    const identity = `${input.sourceKind}:${input.sourceId}`;
    if (migrated.has(identity)) return 0;
    const definition = await manager.getRepository(HookDefinitionEntity).save({
      ownerType: 'project',
      ownerId: input.ownerId,
      boundary: input.boundary,
      phase: input.phase,
      resolution: 'compose',
      enabled: input.enabled,
      order: input.order,
      condition: null,
      revision: 1,
      migrationSource: { kind: input.sourceKind, id: input.sourceId },
    });
    const actionId = randomUUID();
    await manager.getRepository(HookActionEntity).save({
      hookDefinitionId: definition.id,
      kind: 'transform',
      enabled: input.enabled,
      order: 0,
      condition: null,
      revision: 1,
      config: {
        id: actionId,
        kind: 'transform',
        enabled: input.enabled,
        order: 0,
        condition: null,
        transform: { type: 'transform', id: input.transformId },
        config: input.config,
      },
      failurePolicy: { kind: 'continue' },
    } as never);
    migrated.add(identity);
    return 1;
  }

  private async inventoryRemovedAgentColumns(manager: EntityManager) {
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

function legacyEvent(event: string): { boundary: 'run' | 'turn' | 'context' | 'model' | 'tool'; phase: 'before' | 'after' | 'error' | 'cancel' } {
  if (event === 'PreToolUse' || event === 'PermissionRequest') return { boundary: 'tool', phase: 'before' };
  if (event === 'PostToolUse') return { boundary: 'tool', phase: 'after' };
  if (event === 'PreCompact' || event === 'SessionStart' || event === 'UserPromptSubmit') return { boundary: 'context', phase: 'before' };
  if (event === 'Interrupt') return { boundary: 'turn', phase: 'cancel' };
  if (event === 'SessionEnd') return { boundary: 'run', phase: 'after' };
  return { boundary: 'turn', phase: 'after' };
}
