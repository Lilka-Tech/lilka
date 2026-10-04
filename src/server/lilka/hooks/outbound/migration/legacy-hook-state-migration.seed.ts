import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { CONTEXT_COMPRESSION_INPUT_PROMPT, CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { HookEventName } from '@/server/shared/hooks';
import { HookActionEntity } from '../../domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '../../domain/entities/hook-definition.entity';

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
      const seeded = new Set(existing.flatMap((row) => (row.migrationSource ? [`${row.migrationSource.kind}:${row.migrationSource.id}`] : [])));
      let definitions = 0;
      for (const project of await manager.getRepository(ProjectEntity).createQueryBuilder('project').select('project.id', 'id').getRawMany<{ id: string }>()) {
        definitions += await this.ensureProjectDefault(manager, seeded, project.id, 'rtk', false, 'tool_calling_after', 'transform', 'rtk', 0);
        definitions += await this.ensureMemoryExtraction(manager, 'project', project.id);
        definitions += await this.ensureProjectKnowledge(manager, seeded, project.id);
        definitions += await this.ensureProjectCompression(manager, seeded, project.id);
        definitions += await this.ensureProjectInstructions(manager, seeded, project.id);
      }
      const users = (await manager.query('SELECT DISTINCT "ownerId" FROM "hook_definition_entity" WHERE "ownerType" = ?', ['user'])) as { ownerId: string }[];
      for (const user of users) definitions += await this.ensureMemoryExtraction(manager, 'user', user.ownerId);
      return { definitions, diagnostics: 0 };
    });
  }

  async ensureUserMemory(ownerId: string): Promise<void> {
    await this.ensureTargetSchema();
    await this.dataSource.transaction(async (manager) => {
      await this.ensureMemoryExtraction(manager, 'user', ownerId);
    });
  }

  async ensureProjectDefaults(projectId: string): Promise<void> {
    await this.ensureTargetSchema();
    await this.dataSource.transaction(async (manager) => {
      if (!(await manager.getRepository(ProjectEntity).exist({ where: { id: projectId } }))) return;
      const existing = await manager.getRepository(HookDefinitionEntity).find();
      const seeded = new Set(existing.flatMap((row) => (row.migrationSource ? [`${row.migrationSource.kind}:${row.migrationSource.id}`] : [])));
      await this.ensureProjectDefault(manager, seeded, projectId, 'rtk', false, 'tool_calling_after', 'transform', 'rtk', 0);
      await this.ensureMemoryExtraction(manager, 'project', projectId);
      await this.ensureProjectKnowledge(manager, seeded, projectId);
      await this.ensureProjectCompression(manager, seeded, projectId);
      await this.ensureProjectInstructions(manager, seeded, projectId);
    });
  }

  private async ensureMemoryExtraction(manager: EntityManager, ownerType: 'user' | 'project', ownerId: string): Promise<number> {
    const hooks = await manager.getRepository(HookDefinitionEntity).findBy({ ownerType, ownerId });
    const toggleMarker = `native-principal-toggle:${ownerType}:${ownerId}`;
    if (!(await manager.query('SELECT "identity" FROM "hook_migration_marker" WHERE "identity" = ?', [toggleMarker])).length) {
      for (const hook of hooks) {
        if (hook.migrationSource?.kind !== `${ownerType}-memory-default` || hook.event !== 'user_message_before' || hook.order !== 0) continue;
        const actions = await manager.getRepository(HookActionEntity).findBy({ hookDefinitionId: hook.id });
        const action = actions[0];
        const generated =
          actions.length === 1 &&
          action?.config.kind === 'retrieval' &&
          action.config.source.id === `${ownerType}-memory` &&
          action.config.queryTemplate === '{{prompt}}' &&
          action.config.limit === 8 &&
          action.order === 0;
        if (!generated || (hook.enabled && action.enabled)) continue;
        await manager.query('CREATE TABLE IF NOT EXISTS native_memory_settings (scope TEXT PRIMARY KEY, enabled INTEGER NOT NULL)');
        // A native setting already explicitly chosen by the user takes precedence,
        // including the project entity used by the principal injection reader.
        const nativeScope = `${ownerType}:${ownerId}`;
        if (!(await manager.query('SELECT 1 FROM native_memory_settings WHERE scope=?', [nativeScope])).length) {
          if (ownerType === 'project') await manager.getRepository(ProjectEntity).update({ id: ownerId }, { injectMemoryContext: false });
          await manager.query('INSERT OR IGNORE INTO native_memory_settings(scope,enabled) VALUES (?,0)', [nativeScope]);
        }
      }
      await manager.query('INSERT OR IGNORE INTO "hook_migration_marker" ("identity") VALUES (?)', [toggleMarker]);
    }
    // Principal injection is now a settings toggle. Retire only untouched generated
    // retrieval hooks; customized definitions and explicitly disabled choices survive.
    for (const hook of hooks) {
      if (hook.migrationSource?.kind !== `${ownerType}-memory-default` || hook.revision !== 1 || !hook.enabled) continue;
      const actions = await manager.getRepository(HookActionEntity).findBy({ hookDefinitionId: hook.id });
      if (
        actions.length === 1 &&
        actions[0].revision === 1 &&
        actions[0].enabled &&
        actions[0].config.kind === 'retrieval' &&
        actions[0].config.source.id === `${ownerType}-memory`
      ) {
        await manager.getRepository(HookActionEntity).delete({ hookDefinitionId: hook.id });
        await manager.getRepository(HookDefinitionEntity).delete({ id: hook.id });
      }
    }
    const identity = `native-memory-extraction:${ownerType}:${ownerId}`;
    if ((await manager.query('SELECT "identity" FROM "hook_migration_marker" WHERE "identity" = ?', [identity])).length) return 0;
    let exists = false;
    for (const hook of hooks) {
      const actions = await manager.getRepository(HookActionEntity).findBy({ hookDefinitionId: hook.id });
      if (
        actions.some(
          (action) => action.config.kind === 'transform' && action.config.transform.id === 'memory-extraction' && action.config.config.scope === ownerType,
        )
      )
        exists = true;
    }
    // Existing personalized or disabled extraction is authoritative: never add a
    // parallel enabled default that would defeat that choice.
    if (!exists)
      await this.ensureDefinition(manager, new Set(), {
        sourceKind: `${ownerType}-memory-extraction-default`,
        sourceId: ownerId,
        ownerType,
        ownerId,
        enabled: true,
        order: 0,
        event: 'agent_message_after',
        actionKind: 'transform',
        referenceId: 'memory-extraction',
        config: { scope: ownerType },
        condition: { op: 'eq', path: 'trigger.kind', value: 'conversation' },
      });
    await manager.query('INSERT OR IGNORE INTO "hook_migration_marker" ("identity") VALUES (?)', [identity]);
    return exists ? 0 : 1;
  }

  private async ensureProjectKnowledge(manager: EntityManager, seeded: Set<string>, projectId: string): Promise<number> {
    // Default hybrid-semantic Knowledge Labs retrieval on each user message; gated per agent by
    // `injectKnowledgeContext`. Yields nothing until the agent has active lab bindings/sources.
    return this.ensureProjectDefault(manager, seeded, projectId, 'knowledge', true, 'user_message_before', 'retrieval', 'knowledge', 5, {
      op: 'eq',
      path: 'operation.kind',
      value: 'assembly',
    });
  }

  private async ensureProjectCompression(manager: EntityManager, seeded: Set<string>, projectId: string): Promise<number> {
    const projectHooks = await manager.getRepository(HookDefinitionEntity).findBy({ ownerType: 'project', ownerId: projectId });
    for (const hook of projectHooks) {
      if (
        !['project-compression-default', 'project-compression-limit-default'].includes(hook.migrationSource?.kind ?? '') ||
        hook.migrationSource?.id !== projectId
      )
        continue;
      for (const action of await manager.getRepository(HookActionEntity).findBy({ hookDefinitionId: hook.id })) {
        // Repair only the malformed early default, never a user-defined action.
        if (
          action.config.kind === 'agent' &&
          action.config.agent.id === CONTEXT_COMPRESSOR_AGENT_ID &&
          action.config.engineSource === 'conversation' &&
          (action.failurePolicy as { kind: string }).kind === 'abort'
        ) {
          action.failurePolicy = { kind: 'stop' };
          await manager.getRepository(HookActionEntity).save(action);
        }
      }
    }
    const existing = projectHooks.find((hook) => hook.migrationSource?.kind === 'project-compression-default' && hook.migrationSource.id === projectId);
    if (existing) {
      const actions = await manager.getRepository(HookActionEntity).findBy({ hookDefinitionId: existing.id });
      // Upgrade only the untouched native selector. Prompt edits, disabling, ordering
      // and custom actions remain owned by the user.
      if (existing.enabled && existing.revision === 1 && existing.order === 100 && actions.length === 1) {
        const action = actions[0];
        const config = action.config as { kind?: string; transform?: { id?: string }; config?: Record<string, unknown> };
        if (
          action.revision === 1 &&
          action.enabled &&
          config.kind === 'transform' &&
          config.transform?.id === 'compression' &&
          !Object.keys(config.config ?? {}).length
        ) {
          action.kind = 'agent';
          action.config = this.compressionAgentConfig(action.config.id);
          action.failurePolicy = { kind: 'stop' };
          action.revision += 1;
          await manager.getRepository(HookActionEntity).save(action);
        }
      }
    }
    let created = await this.ensureProjectDefault(
      manager,
      seeded,
      projectId,
      'compression',
      true,
      'context_compression_before',
      'agent',
      CONTEXT_COMPRESSOR_AGENT_ID,
      100,
      {
        op: 'eq',
        path: 'operation.kind',
        value: 'compression',
      },
    );
    const limitCreated = await this.ensureProjectDefault(
      manager,
      seeded,
      projectId,
      'compression-limit',
      existing?.enabled ?? true,
      'context_limit_reached',
      'agent',
      CONTEXT_COMPRESSOR_AGENT_ID,
      100,
      {
        op: 'eq',
        path: 'operation.kind',
        value: 'compression',
      },
    );
    if (limitCreated && existing) {
      const beforeActions = await manager.getRepository(HookActionEntity).findBy({ hookDefinitionId: existing.id });
      const limit = (await manager.getRepository(HookDefinitionEntity).findBy({ ownerType: 'project', ownerId: projectId })).find(
        (hook) => hook.migrationSource?.kind === 'project-compression-limit-default' && hook.migrationSource.id === projectId,
      )!;
      if (beforeActions.length) {
        await manager.getRepository(HookActionEntity).delete({ hookDefinitionId: limit.id });
        for (const action of beforeActions) {
          const id = randomUUID();
          await manager
            .getRepository(HookActionEntity)
            .save({ ...action, id, hookDefinitionId: limit.id, config: { ...action.config, id }, createdAt: undefined, updatedAt: undefined });
        }
      }
    }
    created += limitCreated;
    return created;
  }

  private compressionAgentConfig(id: string) {
    return {
      id,
      kind: 'agent' as const,
      enabled: true,
      order: 0,
      condition: null,
      agent: { type: 'agent' as const, id: CONTEXT_COMPRESSOR_AGENT_ID },
      inputTemplate: CONTEXT_COMPRESSION_INPUT_PROMPT,
      engineSource: 'conversation' as const,
      memoryScope: 'none' as const,
      timeoutMs: 120_000,
    };
  }

  private async ensureProjectInstructions(manager: EntityManager, seeded: Set<string>, projectId: string): Promise<number> {
    return this.ensureProjectDefault(manager, seeded, projectId, 'instructions', true, 'user_message_before', 'retrieval', 'agents-md', 10, {
      op: 'eq',
      path: 'operation.kind',
      value: 'assembly',
    });
  }

  private async ensureProjectDefault(
    manager: EntityManager,
    seeded: Set<string>,
    projectId: string,
    name: string,
    enabled: boolean,
    event: HookEventName,
    actionKind: 'transform' | 'retrieval' | 'agent',
    referenceId: string,
    order: number,
    condition?: { op: 'eq'; path: 'operation.kind' | 'trigger.kind'; value: string },
  ): Promise<number> {
    const identity = `project-${name}:${projectId}`;
    const marker = await manager.query('SELECT "identity" FROM "hook_migration_marker" WHERE "identity" = ?', [identity]);
    if (marker.length) return 0;
    const created = await this.ensureDefinition(manager, seeded, {
      sourceKind: `project-${name}-default`,
      sourceId: projectId,
      ownerId: projectId,
      enabled,
      order,
      event,
      actionKind,
      referenceId,
      config: {},
      condition,
    });
    await manager.query('INSERT OR IGNORE INTO "hook_migration_marker" ("identity") VALUES (?)', [identity]);
    return created;
  }

  /**
   * Upgrades an existing `hook_definition_entity` table that still carries the
   * legacy `boundary`/`phase` columns to the flat `event` schema the entity now
   * expects. Databases created before that refactor keep a `NOT NULL`
   * `boundary`/`phase` pair and no `event` column, which makes every
   * `HookDefinitionEntity` query fail with `no such column: ...event` at boot.
   *
   * The upgrade is idempotent (a no-op once `event` exists), transactional, and
   * rebuilds the table so the obsolete `NOT NULL` columns are dropped cleanly on
   * every SQLite version. `event` is derived from the deterministic
   * `migrationSource.kind` written by this seed, falling back to the
   * `boundary`/`phase` pair for any row without a recognized source.
   */
  private async upgradeLegacyDefinitionSchema(): Promise<void> {
    const tables = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'hook_definition_entity'")) as Array<{
      name: string;
    }>;
    if (tables.length === 0) return;
    const columns = (await this.dataSource.query('PRAGMA table_info("hook_definition_entity")')) as Array<{ name: string }>;
    const columnNames = new Set(columns.map(({ name }) => name));
    // Already on the target schema: nothing to do.
    if (columnNames.has('event')) return;
    // Not the legacy layout we know how to translate; leave it for the regular
    // CREATE TABLE IF NOT EXISTS path rather than risk a lossy rewrite.
    if (!columnNames.has('boundary') || !columnNames.has('phase')) return;

    await runSerializedTransaction(this.dataSource, async (manager) => {
      // Re-check inside the transaction to stay safe under concurrent boots.
      const inner = (await manager.query('PRAGMA table_info("hook_definition_entity")')) as Array<{ name: string }>;
      if (inner.some(({ name }) => name === 'event')) return;

      await manager.query('DROP INDEX IF EXISTS "IDX_hook_definition_scope_event"');
      await manager.query('ALTER TABLE "hook_definition_entity" RENAME TO "hook_definition_entity_legacy"');
      await manager.query(
        `CREATE TABLE "hook_definition_entity" ("id" varchar PRIMARY KEY NOT NULL, "ownerType" varchar NOT NULL, "ownerId" varchar NOT NULL, "event" varchar NOT NULL, "resolution" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "revision" integer NOT NULL DEFAULT (1), "migrationSource" text, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`,
      );
      await manager.query(
        `INSERT INTO "hook_definition_entity" ("id", "ownerType", "ownerId", "event", "resolution", "enabled", "order", "condition", "revision", "migrationSource", "createdAt", "updatedAt")
         SELECT "id", "ownerType", "ownerId",
           CASE
             WHEN json_extract("migrationSource", '$.kind') = 'project-rtk-default' THEN 'tool_calling_after'
             WHEN json_extract("migrationSource", '$.kind') = 'project-memory-default' THEN 'user_message_before'
             WHEN json_extract("migrationSource", '$.kind') = 'project-instructions-default' THEN 'user_message_before'
             WHEN json_extract("migrationSource", '$.kind') = 'user-memory-default' THEN 'user_message_before'
             WHEN json_extract("migrationSource", '$.kind') = 'project-compression-default' THEN 'context_compression_before'
             WHEN "boundary" = 'run' AND "phase" = 'before' THEN 'session_start'
             WHEN "boundary" = 'run' AND "phase" = 'after' THEN 'session_end'
             WHEN "boundary" = 'run' AND "phase" = 'cancel' THEN 'run_cancel'
             WHEN "boundary" = 'turn' AND "phase" = 'before' THEN 'agent_message_before'
             WHEN "boundary" = 'turn' AND "phase" = 'after' THEN 'agent_message_after'
             WHEN "boundary" = 'turn' AND "phase" = 'cancel' THEN 'turn_interrupt'
             WHEN "boundary" = 'context' AND "phase" = 'before' THEN 'user_message_before'
             WHEN "boundary" = 'context' AND "phase" = 'after' THEN 'user_message_after'
             WHEN "boundary" = 'tool' AND "phase" = 'before' THEN 'tool_calling_before'
             WHEN "boundary" = 'tool' AND "phase" = 'after' THEN 'tool_calling_after'
             WHEN "boundary" = 'tool' AND ("phase" = 'error' OR "phase" = 'cancel') THEN 'tool_calling_error'
             ELSE NULL
           END,
           "resolution", "enabled", "order", "condition", "revision", "migrationSource", "createdAt", "updatedAt"
         FROM "hook_definition_entity_legacy"
         WHERE (
           CASE
             WHEN json_extract("migrationSource", '$.kind') IN ('project-rtk-default', 'project-memory-default', 'project-instructions-default', 'user-memory-default', 'project-compression-default') THEN 1
             WHEN "boundary" IN ('run', 'turn', 'context', 'tool') AND "phase" IN ('before', 'after', 'cancel', 'error') THEN 1
             ELSE 0
           END
         ) = 1`,
      );
      await manager.query('DROP TABLE "hook_definition_entity_legacy"');
      await manager.query(
        `CREATE INDEX IF NOT EXISTS "IDX_hook_definition_scope_event" ON "hook_definition_entity" ("ownerType", "ownerId", "event", "resolution", "order")`,
      );
      // The RENAME above rewrote hook_action_entity's foreign key to point at the now-dropped
      // `_legacy` table (SQLite follows table renames in child FKs). Rebuild hook_action_entity so
      // its FK points back at `hook_definition_entity`, preserving existing rows.
      await this.repairActionForeignKey(manager);
    });
  }

  /** Rebuilds `hook_action_entity` so its FK references `hook_definition_entity`, not the dropped `_legacy` table. */
  private async repairActionForeignKey(manager: EntityManager): Promise<void> {
    const actionTable = (await manager.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'hook_action_entity'")) as Array<{ sql: string }>;
    // Only rebuild when the FK still dangles at the legacy table.
    if (!actionTable.length || !actionTable[0].sql.includes('hook_definition_entity_legacy')) return;
    await manager.query('ALTER TABLE "hook_action_entity" RENAME TO "hook_action_entity_fk_fix"');
    await manager.query(
      `CREATE TABLE "hook_action_entity" ("id" varchar PRIMARY KEY NOT NULL, "hookDefinitionId" varchar NOT NULL, "kind" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "config" text NOT NULL, "failurePolicy" text NOT NULL, "revision" integer NOT NULL DEFAULT (1), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')), FOREIGN KEY ("hookDefinitionId") REFERENCES "hook_definition_entity" ("id") ON DELETE CASCADE)`,
    );
    await manager.query(
      `INSERT INTO "hook_action_entity" ("id", "hookDefinitionId", "kind", "enabled", "order", "condition", "config", "failurePolicy", "revision", "createdAt", "updatedAt")
       SELECT "id", "hookDefinitionId", "kind", "enabled", "order", "condition", "config", "failurePolicy", "revision", "createdAt", "updatedAt" FROM "hook_action_entity_fk_fix"`,
    );
    await manager.query('DROP TABLE "hook_action_entity_fk_fix"');
    await manager.query(`CREATE INDEX IF NOT EXISTS "IDX_hook_action_order" ON "hook_action_entity" ("hookDefinitionId", "order", "id")`);
  }

  private async ensureTargetSchema() {
    await this.dataSource.query('CREATE TABLE IF NOT EXISTS "hook_migration_marker" ("identity" varchar PRIMARY KEY NOT NULL)');
    await this.upgradeLegacyDefinitionSchema();
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_definition_entity" ("id" varchar PRIMARY KEY NOT NULL, "ownerType" varchar NOT NULL, "ownerId" varchar NOT NULL, "event" varchar NOT NULL, "resolution" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "revision" integer NOT NULL DEFAULT (1), "migrationSource" text, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`,
    );
    await this.dataSource.query(
      `CREATE INDEX IF NOT EXISTS "IDX_hook_definition_scope_event" ON "hook_definition_entity" ("ownerType", "ownerId", "event", "resolution", "order")`,
    );
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_action_entity" ("id" varchar PRIMARY KEY NOT NULL, "hookDefinitionId" varchar NOT NULL, "kind" varchar NOT NULL, "enabled" boolean NOT NULL DEFAULT (1), "order" integer NOT NULL DEFAULT (0), "condition" text, "config" text NOT NULL, "failurePolicy" text NOT NULL, "revision" integer NOT NULL DEFAULT (1), "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')), FOREIGN KEY ("hookDefinitionId") REFERENCES "hook_definition_entity" ("id") ON DELETE CASCADE)`,
    );
    await this.dataSource.query(`CREATE INDEX IF NOT EXISTS "IDX_hook_action_order" ON "hook_action_entity" ("hookDefinitionId", "order", "id")`);
    // Self-heal databases whose earlier boundary→event migration left hook_action_entity's FK
    // dangling at the dropped `_legacy` table (the column migration returns early on such DBs).
    await runSerializedTransaction(this.dataSource, async (manager) => this.repairActionForeignKey(manager));
    await this.dataSource.query(
      `CREATE TABLE IF NOT EXISTS "hook_migration_diagnostic_entity" ("id" varchar PRIMARY KEY NOT NULL, "sourceKind" varchar NOT NULL, "sourceId" varchar NOT NULL, "code" varchar NOT NULL, "ownerId" varchar)`,
    );
    await this.dataSource.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_hook_migration_diagnostic_source" ON "hook_migration_diagnostic_entity" ("sourceKind", "sourceId")`,
    );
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
      event: HookEventName;
      actionKind: 'transform' | 'retrieval' | 'agent';
      referenceId: string;
      config: Record<string, unknown>;
      condition?: { op: 'eq'; path: 'operation.kind' | 'trigger.kind'; value: string };
    },
  ) {
    const identity = `${input.sourceKind}:${input.sourceId}`;
    if (migrated.has(identity)) return 0;
    const definition = await manager.getRepository(HookDefinitionEntity).save({
      ownerType: input.ownerType ?? 'project',
      ownerId: input.ownerId,
      event: input.event,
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
      config:
        input.actionKind === 'agent'
          ? this.compressionAgentConfig(actionId)
          : {
              id: actionId,
              kind: input.actionKind,
              enabled: input.enabled,
              order: 0,
              condition: null,
              ...(input.actionKind === 'transform'
                ? { transform: { type: 'transform', id: input.referenceId }, config: input.config }
                : { source: { type: 'retrieval', id: input.referenceId }, queryTemplate: '{{prompt}}', limit: 8 }),
            },
      failurePolicy: { kind: input.actionKind === 'agent' ? 'stop' : 'continue' },
    } as never);
    migrated.add(identity);
    return 1;
  }
}
