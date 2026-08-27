import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { WorkspaceRootService } from '../../domain/services/workspace-root.service';

export const WORKSPACE_ROOT_MIGRATION_ID = '202608270001-managed-workspace-roots';

@Injectable()
export class WorkspaceRootMigrationSeed implements OnApplicationBootstrap {
  private migration?: Promise<void>;
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(WorkspaceRootMigrationSeed.name) private readonly logger: PinoLogger,
    private readonly roots: WorkspaceRootService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.ensureMigrated();
  }

  ensureMigrated(): Promise<void> {
    this.migration ??= serializeDataSourceWrite(this.dataSource, () => this.run());
    return this.migration;
  }

  private async run(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_root_entity (
        id varchar PRIMARY KEY NOT NULL, projectId varchar, repositoryId text NOT NULL, repositoryPath text NOT NULL,
        gitCommonDir text NOT NULL, branch text NOT NULL, worktreePath text NOT NULL, kind text NOT NULL DEFAULT 'physical_checkout',
        sourceRootId varchar, headSha text NOT NULL, status text NOT NULL DEFAULT 'active', syncError text, upstream text,
        publishedAt datetime, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_root_git_branch ON workspace_root_entity(gitCommonDir, branch)');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_workspace_root_project_repository ON workspace_root_entity(projectId, repositoryId)');
      await this.addColumn(manager, 'workspace_root_entity', 'sourceBaseSha', 'text');
      await this.addColumn(manager, 'workspace_root_entity', 'lastPromotedHeadSha', 'text');
      await this.addColumn(manager, 'workspace_root_entity', 'ahead', 'integer');
      await this.addColumn(manager, 'workspace_root_entity', 'behind', 'integer');
      await this.addColumn(manager, 'workspace_root_entity', 'publishedSha', 'text');
      await this.addColumn(manager, 'workspace_root_entity', 'publishError', 'text');
      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_root_promotion_entity (
        id varchar PRIMARY KEY NOT NULL, sourceRootId text NOT NULL, promotedRootId text NOT NULL,
        expectedSourceHeadSha text NOT NULL, promotedHeadSha text NOT NULL, resultHeadSha text, mergeCommitSha text,
        technicalWorktreePath text, status text NOT NULL DEFAULT 'pending', attempt integer NOT NULL DEFAULT 0,
        conflictData text, validationResult text, error text, completedAt datetime,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE INDEX IF NOT EXISTS idx_workspace_root_promotion_source ON workspace_root_promotion_entity(sourceRootId, createdAt)');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_workspace_root_promotion_feature ON workspace_root_promotion_entity(promotedRootId, createdAt)');
      await this.addColumn(manager, 'workspace_lineage_entity', 'workspaceRootId', 'varchar');
      await this.addColumn(manager, 'workspace_session_entity', 'workspaceRootId', 'varchar');
      await this.addColumn(manager, 'workspace_session_entity', 'syncedRootSha', 'text');
      await this.addColumn(manager, 'workspace_session_entity', 'pendingRootSha', 'text');
      await this.addColumn(manager, 'workspace_session_entity', 'syncStatus', "text NOT NULL DEFAULT 'synced'");
      await this.addColumn(manager, 'workspace_session_entity', 'conflictData', 'text');
      await this.addColumn(manager, 'workspace_session_entity', 'reconciliationAttempts', 'integer NOT NULL DEFAULT 0');
      await this.addColumn(manager, 'task_revision_entity', 'workspaceRootId', 'varchar');
      await this.addColumn(manager, 'task_revision_entity', 'patch', 'text');
      await this.addColumn(manager, 'task_revision_entity', 'integrationCommitSha', 'text');
      await this.addColumn(manager, 'task_revision_entity', 'kind', "text NOT NULL DEFAULT 'agent_change'");
      await this.addColumn(manager, 'conversation_entity', 'workspaceRootSelection', 'text');
      await this.addColumn(manager, 'message_entity', 'workspaceSegmentId', 'varchar');
      await manager.query(`CREATE TABLE IF NOT EXISTS conversation_workspace_segment_entity (
        id varchar PRIMARY KEY NOT NULL, conversationId text NOT NULL, ordinal integer NOT NULL,
        rootSelection text NOT NULL, lineageIds text NOT NULL, branches text NOT NULL,
        endedAt datetime, startedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_conversation_workspace_segment_ordinal ON conversation_workspace_segment_entity(conversationId, ordinal)',
      );
      await this.addColumn(manager, 'task_entity', 'workspaceRootId', 'varchar');
      await this.addColumn(manager, 'task_entity', 'workspaceReconciliationRequestId', 'varchar');
      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_reconciliation_request_entity (
        id varchar PRIMARY KEY NOT NULL, lineageId text NOT NULL, sessionId text NOT NULL, ownerTaskId text NOT NULL,
        rootHeadSha text NOT NULL, promotionId text, technicalWorktreePath text, originalRevisionId text, originalPatch text, conflictData text,
        attempt integer NOT NULL DEFAULT 1, status text NOT NULL DEFAULT 'pending', reconciliationTaskId text,
        error text, completedAt datetime, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(
        'CREATE INDEX IF NOT EXISTS idx_workspace_reconciliation_request_status ON workspace_reconciliation_request_entity(status, createdAt)',
      );
      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_root_event_entity (
        id varchar PRIMARY KEY NOT NULL, projectId text NOT NULL, rootId text NOT NULL, sequence integer NOT NULL,
        type text NOT NULL, idempotencyKey text NOT NULL, payload text, occurredAt datetime NOT NULL,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_root_event_project_sequence ON workspace_root_event_entity(projectId, sequence)');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_root_event_idempotency ON workspace_root_event_entity(idempotencyKey)');
      const projects = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='project_entity'")) as unknown[];
      if (projects.length) await manager.query('UPDATE project_entity SET autoIntegrateAgencyTasks = 1, autoIntegrateConversations = 1');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        WORKSPACE_ROOT_MIGRATION_ID,
        JSON.stringify({ kind: 'expand', entity: 'workspace_root_entity' }),
      ]);
    });
    await this.reconcileLegacyLineages();
    this.logger.info(`Workspace root migration checked: ${WORKSPACE_ROOT_MIGRATION_ID}`);
  }

  private async reconcileLegacyLineages(): Promise<void> {
    const rows = (await this.dataSource.query(
      'SELECT id, projectId, repositoryId, repositoryPath, destinationBranch FROM workspace_lineage_entity WHERE workspaceRootId IS NULL',
    )) as Array<{ id: string; projectId: string | null; repositoryId: string | null; repositoryPath: string; destinationBranch: string }>;
    for (const lineage of rows) {
      try {
        const root = await this.roots.ensurePhysicalRoot({
          projectId: lineage.projectId,
          repositoryId: lineage.repositoryId ?? undefined,
          repositoryPath: lineage.repositoryPath,
          branch: lineage.destinationBranch,
        });
        await this.dataSource.query('UPDATE workspace_lineage_entity SET workspaceRootId = ? WHERE id = ?', [root.id, lineage.id]);
        await this.dataSource.query(
          "UPDATE workspace_session_entity SET workspaceRootId = ?, syncedRootSha = COALESCE(syncedRootSha, ?), syncStatus = COALESCE(syncStatus, 'synced') WHERE lineageId = ?",
          [root.id, root.headSha, lineage.id],
        );
        await this.dataSource.query('UPDATE task_revision_entity SET workspaceRootId = ? WHERE lineageId = ? AND workspaceRootId IS NULL', [
          root.id,
          lineage.id,
        ]);
      } catch (error) {
        this.logger.warn(`Workspace root reconciliation paused lineageId="${lineage.id}": ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private async addColumn(manager: { query: (sql: string) => Promise<unknown> }, table: string, name: string, definition: string): Promise<void> {
    const exists = (await manager.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='${table}'`)) as unknown[];
    if (!exists.length) return;
    const columns = new Set(((await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has(name)) await manager.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
  }
}
