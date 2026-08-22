import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const COMPOSITE_WORKSPACE_MIGRATION_ID = '202608210002-composite-workspace-foundation';
export const COMPOSITE_WORKSPACE_LEGACY_MODE_MIGRATION_ID = '202608210004-composite-workspace-legacy-mode';
export const COMPOSITE_WORKSPACE_MEMBERSHIP_BACKOFF_MIGRATION_ID = '202608211002-composite-workspace-membership-backoff';

const UUID_SQL =
  "lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-a' || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))";

/** Expand/backfill migration for composite workspaces. Existing lineages become one-member bundles. */
@Injectable()
export class CompositeWorkspaceMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(CompositeWorkspaceMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.runMigrations());
  }

  private async runMigrations(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [COMPOSITE_WORKSPACE_MIGRATION_ID])) as unknown[];
      if (applied.length) return;

      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_bundle_entity (
        id varchar PRIMARY KEY NOT NULL, projectId varchar, rootTaskId text, rootConversationId text,
        sourceRootPath text NOT NULL, activeCompositeRootPath text, status text NOT NULL DEFAULT 'preparing',
        schemaVersion integer NOT NULL DEFAULT 1, preparationError text, retentionUntil datetime,
        lastMeaningfulActivityAt datetime, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE INDEX IF NOT EXISTS idx_workspace_bundle_project_status ON workspace_bundle_entity(projectId, status)');
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_bundle_root_conversation ON workspace_bundle_entity(rootConversationId) WHERE rootConversationId IS NOT NULL',
      );

      await this.addColumn(manager, 'workspace_lineage_entity', 'workspaceBundleId', 'varchar');
      await this.addColumn(manager, 'workspace_lineage_entity', 'repositoryRelativePath', 'text');
      await this.addColumn(manager, 'workspace_lineage_entity', 'repositoryId', 'text');
      await this.addColumn(manager, 'conversation_entity', 'workspaceBundleId', 'varchar');
      await this.addColumn(manager, 'task_entity', 'workspaceBundleId', 'text');
      await this.addColumn(manager, 'execution_trace_entity', 'workspaceBundleId', 'varchar');
      await this.addColumn(manager, 'task_revision_entity', 'revisionSetId', 'text');

      await manager.query(`INSERT OR IGNORE INTO workspace_bundle_entity (
          id, projectId, rootTaskId, rootConversationId, sourceRootPath, activeCompositeRootPath, status,
          schemaVersion, retentionUntil, lastMeaningfulActivityAt, createdAt, updatedAt
        ) SELECT id, projectId, rootTaskId, rootConversationId, repositoryPath, activeWorktreePath,
          CASE WHEN status = 'promoted' THEN 'promoted' WHEN status = 'abandoned' THEN 'abandoned' ELSE 'active' END, 0,
          retentionUntil, lastMeaningfulActivityAt, createdAt, updatedAt
        FROM workspace_lineage_entity WHERE workspaceBundleId IS NULL`);
      await manager.query(`UPDATE workspace_lineage_entity SET workspaceBundleId = id
        WHERE workspaceBundleId IS NULL AND EXISTS (SELECT 1 FROM workspace_bundle_entity bundle WHERE bundle.id = workspace_lineage_entity.id)`);
      await manager.query(
        "UPDATE workspace_lineage_entity SET repositoryRelativePath = '.', repositoryId = id WHERE workspaceBundleId IS NOT NULL AND repositoryRelativePath IS NULL",
      );
      await manager.query(`UPDATE conversation_entity SET workspaceBundleId = (
        SELECT workspaceBundleId FROM workspace_lineage_entity WHERE id = conversation_entity.workspaceLineageId
      ) WHERE workspaceBundleId IS NULL AND workspaceLineageId IS NOT NULL`);
      await manager.query(`UPDATE task_entity SET workspaceBundleId = (
        SELECT workspaceBundleId FROM workspace_lineage_entity WHERE id = task_entity.workspaceLineageId
      ) WHERE workspaceBundleId IS NULL AND workspaceLineageId IS NOT NULL`);
      await manager.query(`UPDATE execution_trace_entity SET workspaceBundleId = (
        SELECT workspaceBundleId FROM workspace_lineage_entity WHERE id = execution_trace_entity.workspaceLineageId
      ) WHERE workspaceBundleId IS NULL AND workspaceLineageId IS NOT NULL`);

      await this.dropLegacyRootConversationIndexes(manager);
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_lineage_bundle_relative_path ON workspace_lineage_entity(workspaceBundleId, repositoryRelativePath) WHERE workspaceBundleId IS NOT NULL',
      );

      await manager.query(`CREATE TABLE IF NOT EXISTS task_revision_set_entity (
        id varchar PRIMARY KEY NOT NULL, taskId text NOT NULL, attempt integer NOT NULL DEFAULT 1,
        executionAttemptId text, workspaceBundleId text NOT NULL, status text NOT NULL DEFAULT 'open', executionStatus text,
        expectedMemberCount integer NOT NULL DEFAULT 0, capturedMemberCount integer NOT NULL DEFAULT 0,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_task_revision_set_attempt ON task_revision_set_entity(taskId, attempt)');
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_task_revision_set_execution_attempt ON task_revision_set_entity(taskId, executionAttemptId) WHERE executionAttemptId IS NOT NULL',
      );
      await manager.query('CREATE INDEX IF NOT EXISTS idx_task_revision_set_bundle_created ON task_revision_set_entity(workspaceBundleId, createdAt)');
      await manager.query(`INSERT OR IGNORE INTO task_revision_set_entity (
          id, taskId, attempt, executionAttemptId, workspaceBundleId, status, executionStatus,
          expectedMemberCount, capturedMemberCount, createdAt, updatedAt
        ) SELECT ${UUID_SQL}, revision.taskId, revision.attempt, revision.executionAttemptId, lineage.workspaceBundleId,
          'complete', revision.executionStatus, 1, 1, MIN(revision.createdAt), MIN(revision.createdAt)
        FROM task_revision_entity revision
        JOIN workspace_lineage_entity lineage ON lineage.id = revision.lineageId
        WHERE lineage.workspaceBundleId IS NOT NULL
        GROUP BY revision.taskId, revision.attempt, revision.executionAttemptId, lineage.workspaceBundleId`);
      await manager.query(`UPDATE task_revision_entity SET revisionSetId = (
        SELECT revisionSet.id FROM task_revision_set_entity revisionSet
        JOIN workspace_lineage_entity lineage ON lineage.workspaceBundleId = revisionSet.workspaceBundleId
        WHERE lineage.id = task_revision_entity.lineageId AND revisionSet.taskId = task_revision_entity.taskId
          AND revisionSet.attempt = task_revision_entity.attempt
        LIMIT 1
      ) WHERE revisionSetId IS NULL`);

      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_bundle_promotion_entity (
        id varchar PRIMARY KEY NOT NULL, workspaceBundleId text NOT NULL, revisionSetId text NOT NULL,
        status text NOT NULL DEFAULT 'pending', error text, completedAt datetime,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(
        'CREATE INDEX IF NOT EXISTS idx_workspace_bundle_promotion_bundle_created ON workspace_bundle_promotion_entity(workspaceBundleId, createdAt)',
      );
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_bundle_promotion_revision_set ON workspace_bundle_promotion_entity(revisionSetId)');
      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_bundle_promotion_member_entity (
        id varchar PRIMARY KEY NOT NULL, promotionId text NOT NULL, lineageId text NOT NULL, revisionId text NOT NULL,
        status text NOT NULL DEFAULT 'pending', promotedSha text, error text, completedAt datetime,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_bundle_promotion_member_lineage ON workspace_bundle_promotion_member_entity(promotionId, lineageId)',
      );
      await manager.query(
        'CREATE INDEX IF NOT EXISTS idx_workspace_bundle_promotion_member_status ON workspace_bundle_promotion_member_entity(promotionId, status)',
      );

      await this.replaceLegacyTaskRevisionUniqueIndexes(manager);
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        COMPOSITE_WORKSPACE_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-and-backfill', legacyLineages: 'one-member-bundles', schemaVersion: 1 }),
      ]);
    });
    await this.dataSource.transaction(async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [COMPOSITE_WORKSPACE_LEGACY_MODE_MIGRATION_ID])) as unknown[];
      if (applied.length) return;
      await manager.query(`UPDATE workspace_bundle_entity SET schemaVersion = 0
        WHERE EXISTS (
          SELECT 1 FROM workspace_lineage_entity lineage
          WHERE lineage.id = workspace_bundle_entity.id
            AND lineage.workspaceBundleId = workspace_bundle_entity.id
            AND lineage.repositoryRelativePath = '.'
        ) AND (SELECT COUNT(*) FROM workspace_lineage_entity member WHERE member.workspaceBundleId = workspace_bundle_entity.id) = 1`);
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        COMPOSITE_WORKSPACE_LEGACY_MODE_MIGRATION_ID,
        JSON.stringify({ kind: 'corrective-backfill', legacyBundles: 'schemaVersion-0' }),
      ]);
    });
    await this.dataSource.transaction(async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [
        COMPOSITE_WORKSPACE_MEMBERSHIP_BACKOFF_MIGRATION_ID,
      ])) as unknown[];
      if (applied.length) return;
      await this.addColumn(manager, 'workspace_bundle_entity', 'membershipReconciliationFailureCount', 'integer NOT NULL DEFAULT 0');
      await this.addColumn(manager, 'workspace_bundle_entity', 'membershipReconciliationBackoffUntil', 'datetime');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        COMPOSITE_WORKSPACE_MEMBERSHIP_BACKOFF_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-only', columns: ['membershipReconciliationFailureCount', 'membershipReconciliationBackoffUntil'] }),
      ]);
    });
    this.logger.info(`Composite workspace migration checked: ${COMPOSITE_WORKSPACE_MIGRATION_ID}`);
  }

  private async dropLegacyRootConversationIndexes(manager: EntityManager): Promise<void> {
    const indexes = (await manager.query("PRAGMA index_list('workspace_lineage_entity')")) as Array<{ name: string; unique: number }>;
    for (const index of indexes) {
      if (!index.unique || index.name.startsWith('sqlite_autoindex')) continue;
      const columns = (await manager.query(`PRAGMA index_info("${index.name}")`)) as Array<{ name: string }>;
      if (columns.length === 1 && columns[0]?.name === 'rootConversationId') await manager.query(`DROP INDEX IF EXISTS "${index.name}"`);
    }
  }

  private async replaceLegacyTaskRevisionUniqueIndexes(manager: EntityManager): Promise<void> {
    const indexes = (await manager.query("PRAGMA index_list('task_revision_entity')")) as Array<{ name: string; unique: number }>;
    for (const index of indexes) {
      if (!index.unique || index.name.startsWith('sqlite_autoindex')) continue;
      const columns = (await manager.query(`PRAGMA index_info("${index.name}")`)) as Array<{ name: string }>;
      const names = columns.map((column) => column.name).join(',');
      if (names === 'taskId,attempt' || names === 'taskId,executionAttemptId') await manager.query(`DROP INDEX IF EXISTS "${index.name}"`);
    }
    await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_task_revision_attempt_lineage ON task_revision_entity(taskId, attempt, lineageId)');
    await manager.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_task_revision_execution_attempt_lineage ON task_revision_entity(taskId, executionAttemptId, lineageId) WHERE executionAttemptId IS NOT NULL',
    );
  }

  private async addColumn(manager: EntityManager, table: string, name: string, definition: string): Promise<void> {
    const exists = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [table])) as unknown[];
    if (!exists.length) return;
    const columns = new Set(((await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has(name)) await manager.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
  }
}
