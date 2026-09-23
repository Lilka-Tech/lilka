import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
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
        definitions += await this.ensureProjectDefault(manager, seeded, project.id, 'rtk', false, 'tool', 'after', 'transform', 'rtk', 0);
        definitions += await this.ensureProjectDefault(manager, seeded, project.id, 'memory', true, 'context', 'before', 'retrieval', 'project-memory', 0);
        definitions += await this.ensureProjectCompression(manager, seeded, project.id);
        definitions += await this.ensureProjectInstructions(manager, seeded, project.id);
      }
      return { definitions, diagnostics: 0 };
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
      if (!(await manager.getRepository(ProjectEntity).exist({ where: { id: projectId } }))) return;
      const existing = await manager.getRepository(HookDefinitionEntity).find();
      const seeded = new Set(existing.flatMap((row) => (row.migrationSource ? [`${row.migrationSource.kind}:${row.migrationSource.id}`] : [])));
      await this.ensureProjectDefault(manager, seeded, projectId, 'rtk', false, 'tool', 'after', 'transform', 'rtk', 0);
      await this.ensureProjectDefault(manager, seeded, projectId, 'memory', true, 'context', 'before', 'retrieval', 'project-memory', 0);
      await this.ensureProjectCompression(manager, seeded, projectId);
      await this.ensureProjectInstructions(manager, seeded, projectId);
    });
  }

  private async ensureProjectCompression(manager: EntityManager, seeded: Set<string>, projectId: string): Promise<number> {
    return this.ensureProjectDefault(manager, seeded, projectId, 'compression', true, 'context', 'before', 'transform', 'compression', 100, {
      op: 'eq',
      path: 'operation.kind',
      value: 'compression',
    });
  }

  private async ensureProjectInstructions(manager: EntityManager, seeded: Set<string>, projectId: string): Promise<number> {
    return this.ensureProjectDefault(manager, seeded, projectId, 'instructions', true, 'context', 'before', 'retrieval', 'agents-md', 10, {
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
    boundary: 'tool' | 'context',
    phase: 'before' | 'after',
    actionKind: 'transform' | 'retrieval',
    referenceId: string,
    order: number,
    condition?: { op: 'eq'; path: 'operation.kind'; value: string },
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
      boundary,
      phase,
      actionKind,
      referenceId,
      config: {},
      condition,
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
}
