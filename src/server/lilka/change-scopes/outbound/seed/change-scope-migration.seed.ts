import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const MIGRATION_ID = '202608210001-change-scopes-v1';
const REVIEW_MIGRATION_ID = '202608210002-change-scopes-review-v1';
const MULTI_REPOSITORY_MIGRATION_ID = '202608210003-change-scopes-multi-repository-v1';
const MULTI_REPOSITORY_INDEX_FIX_MIGRATION_ID = '202608210004-change-scopes-multi-repository-snapshot-index-v1';

@Injectable()
export class ChangeScopeMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ChangeScopeMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.runMigrations());
  }

  private async runMigrations(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await this.dataSource.transaction(async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      await manager.query(`CREATE TABLE IF NOT EXISTS change_scope_entity (
        id varchar PRIMARY KEY NOT NULL,
        projectId text NOT NULL,
        ownerKind text NOT NULL,
        taskId text,
        agentId text,
        conversationId text,
        generationRunId text,
        repositoryPath text NOT NULL,
        destinationBranch text NOT NULL,
        baseSha text NOT NULL,
        headSha text,
        workspacePath text,
        workspaceDriver text NOT NULL DEFAULT 'git_worktree',
        legacyLineageId text,
        changeVersion integer NOT NULL DEFAULT 0,
        status text NOT NULL DEFAULT 'preparing',
        freshness text NOT NULL DEFAULT 'reconciling',
        statusReason text,
        pendingFeedback boolean NOT NULL DEFAULT 0,
        latestSnapshotId text,
        integratedSnapshotId text,
        lastMeaningfulActivityAt datetime,
        integrationEligibleAt datetime,
        integratedAt datetime,
        retentionUntil datetime,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_lease_entity (
        id varchar PRIMARY KEY NOT NULL,
        scopeId text NOT NULL,
        executionId text NOT NULL,
        agentId text NOT NULL,
        stepId text,
        attemptId text NOT NULL,
        mode text NOT NULL DEFAULT 'write',
        startedAt datetime NOT NULL,
        heartbeatAt datetime NOT NULL,
        releasedAt datetime,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(`CREATE TABLE IF NOT EXISTS change_snapshot_entity (
        id varchar PRIMARY KEY NOT NULL,
        scopeId text NOT NULL,
        version integer NOT NULL,
        baseSha text NOT NULL,
        headSha text,
        diffHash text NOT NULL,
        changes text,
        changedFiles text,
        executionId text,
        attemptId text,
        validationSummary text,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(`CREATE TABLE IF NOT EXISTS change_scope_event_entity (
        id varchar PRIMARY KEY NOT NULL,
        projectId text NOT NULL,
        scopeId text NOT NULL,
        sequence integer NOT NULL,
        type text NOT NULL,
        idempotencyKey text NOT NULL,
        payload text,
        occurredAt datetime NOT NULL,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE INDEX IF NOT EXISTS idx_change_scope_project_status ON change_scope_entity(projectId, status)');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_change_scope_task ON change_scope_entity(taskId) WHERE taskId IS NOT NULL');
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_change_scope_generation_run ON change_scope_entity(generationRunId) WHERE generationRunId IS NOT NULL',
      );
      await manager.query('CREATE INDEX IF NOT EXISTS idx_workspace_lease_active ON workspace_lease_entity(scopeId, releasedAt)');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_lease_attempt ON workspace_lease_entity(scopeId, executionId, attemptId)');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_change_snapshot_version ON change_snapshot_entity(scopeId, version)');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_change_event_project_sequence ON change_scope_event_entity(projectId, sequence)');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_change_event_scope_sequence ON change_scope_event_entity(scopeId, sequence)');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_change_event_idempotency ON change_scope_event_entity(idempotencyKey)');
      const scopeColumns = (await manager.query('PRAGMA table_info(change_scope_entity)')) as Array<{ name: string }>;
      if (!scopeColumns.some((column) => column.name === 'pendingFeedback')) {
        await manager.query('ALTER TABLE change_scope_entity ADD COLUMN pendingFeedback boolean NOT NULL DEFAULT 0');
      }
      const taskTable = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='task_entity'")) as Array<{ name: string }>;
      const lineageTable = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_lineage_entity'")) as Array<{
        name: string;
      }>;
      if (taskTable.length && lineageTable.length) {
        await manager.query(`INSERT OR IGNORE INTO change_scope_entity (
          id, projectId, ownerKind, taskId, repositoryPath, destinationBranch,
          baseSha, headSha, workspacePath, legacyLineageId, changeVersion, status,
          freshness, lastMeaningfulActivityAt, createdAt, updatedAt
        )
        SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-a' || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6))),
          t.projectId, 'agency_task', t.id, l.repositoryPath, l.destinationBranch,
          l.baseSha, l.continuationHeadSha, l.activeWorktreePath, l.id, 0,
          CASE WHEN l.status = 'promoted' THEN 'integrated' ELSE 'active' END,
          'reconciling', COALESCE(l.lastMeaningfulActivityAt, t.updatedAt), t.createdAt, t.updatedAt
        FROM task_entity t
        JOIN workspace_lineage_entity l ON l.id = t.workspaceLineageId
        WHERE t.agencyId IS NOT NULL AND t.projectId IS NOT NULL AND l.activeWorktreePath IS NOT NULL`);
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'structural-and-data', schemaVersion: 1, module: 'change-scopes' }),
      ]);
      const foreignKeys = (await manager.query('PRAGMA foreign_key_check')) as unknown[];
      if (foreignKeys.length) throw new Error(`Change scope migration failed foreign_key_check (${foreignKeys.length} violations)`);
    });
    await this.dataSource.transaction(async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [REVIEW_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      const table = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='change_scope_entity'")) as Array<{ name: string }>;
      if (!table.length) return;
      const columns = (await manager.query('PRAGMA table_info(change_scope_entity)')) as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'pendingFeedback')) {
        await manager.query('ALTER TABLE change_scope_entity ADD COLUMN pendingFeedback boolean NOT NULL DEFAULT 0');
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        REVIEW_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-only', schemaVersion: 2, module: 'change-scopes' }),
      ]);
    });
    await this.dataSource.transaction(async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MULTI_REPOSITORY_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      await manager.query(`CREATE TABLE IF NOT EXISTS change_scope_repository_entity (
        id varchar PRIMARY KEY NOT NULL,
        scopeId text NOT NULL,
        repositoryId text NOT NULL,
        repositoryRelativePath text NOT NULL,
        repositoryPath text NOT NULL,
        workspacePath text NOT NULL,
        workspaceBundleId text,
        lineageId text,
        workspaceSessionId text,
        destinationBranch text NOT NULL,
        baseSha text NOT NULL,
        headSha text,
        changeVersion integer NOT NULL DEFAULT 0,
        status text NOT NULL DEFAULT 'preparing',
        freshness text NOT NULL DEFAULT 'reconciling',
        statusReason text,
        latestSnapshotId text,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_change_scope_repository_identity ON change_scope_repository_entity(scopeId, repositoryId)');
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_change_scope_repository_path ON change_scope_repository_entity(scopeId, repositoryRelativePath)',
      );
      const snapshotColumns = (await manager.query('PRAGMA table_info(change_snapshot_entity)')) as Array<{ name: string }>;
      if (!snapshotColumns.some((column) => column.name === 'repositoryScopeId')) {
        await manager.query('ALTER TABLE change_snapshot_entity ADD COLUMN repositoryScopeId text');
      }
      if (!snapshotColumns.some((column) => column.name === 'repositoryId')) {
        await manager.query('ALTER TABLE change_snapshot_entity ADD COLUMN repositoryId text');
      }
      if (!snapshotColumns.some((column) => column.name === 'repositoryRelativePath')) {
        await manager.query('ALTER TABLE change_snapshot_entity ADD COLUMN repositoryRelativePath text');
      }
      await manager.query('DROP INDEX IF EXISTS uq_change_snapshot_version');
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_change_snapshot_aggregate_version ON change_snapshot_entity(scopeId, version) WHERE repositoryScopeId IS NULL',
      );
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_change_snapshot_repository_version ON change_snapshot_entity(repositoryScopeId, version) WHERE repositoryScopeId IS NOT NULL',
      );
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MULTI_REPOSITORY_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-only', schemaVersion: 3, module: 'change-scopes', feature: 'multi-repository' }),
      ]);
    });
    await this.dataSource.transaction(async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MULTI_REPOSITORY_INDEX_FIX_MIGRATION_ID])) as Array<{
        id: string;
      }>;
      if (applied.length) return;
      await manager.query('DROP INDEX IF EXISTS uq_change_snapshot_repository_version');
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_change_snapshot_aggregate_version ON change_snapshot_entity(scopeId, version) WHERE repositoryScopeId IS NULL',
      );
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS uq_change_snapshot_repository_version ON change_snapshot_entity(repositoryScopeId, version) WHERE repositoryScopeId IS NOT NULL',
      );
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MULTI_REPOSITORY_INDEX_FIX_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-only', schemaVersion: 4, module: 'change-scopes', feature: 'multi-repository-snapshot-indexes' }),
      ]);
    });
    this.logger.info(`Change scope migration checked: ${MIGRATION_ID}`);
  }
}
