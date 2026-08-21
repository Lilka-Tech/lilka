import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const WORKSPACE_SESSION_MIGRATION_ID = '202608210001-immutable-workspace-sessions';

@Injectable()
export class WorkspaceSessionMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(WorkspaceSessionMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.runMigration());
  }

  private async runMigration(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [WORKSPACE_SESSION_MIGRATION_ID])) as unknown[];
      if (applied.length) {
        await manager.query(`UPDATE workspace_session_entity SET finalSha = NULL WHERE status = 'active' AND closedAt IS NULL`);
        await manager.query('CREATE INDEX IF NOT EXISTS idx_task_revision_workspace_session ON task_revision_entity(workspaceSessionId, createdAt)');
        return;
      }

      await manager.query(`CREATE TABLE IF NOT EXISTS workspace_session_entity (
        id varchar PRIMARY KEY NOT NULL,
        lineageId text NOT NULL,
        ordinal integer NOT NULL,
        initialSha text NOT NULL,
        finalSha text,
        integrationCommitSha text,
        worktreePath text NOT NULL,
        branch text NOT NULL,
        status text NOT NULL DEFAULT 'active',
        closedAt datetime,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_session_ordinal ON workspace_session_entity(lineageId, ordinal)');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_workspace_session_status ON workspace_session_entity(lineageId, status)');
      await this.addColumn(manager, 'workspace_lineage_entity', 'activeSessionId', 'text');
      await this.addColumn(manager, 'task_revision_entity', 'workspaceSessionId', 'text');
      await this.addColumn(manager, 'task_revision_entity', 'parentRevisionId', 'text');
      await this.addColumn(manager, 'task_revision_entity', 'observedStartSha', 'text');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_task_revision_workspace_session ON task_revision_entity(workspaceSessionId, createdAt)');

      await manager.query(`INSERT OR IGNORE INTO workspace_session_entity (
          id, lineageId, ordinal, initialSha, finalSha, integrationCommitSha, worktreePath, branch, status, closedAt, createdAt, updatedAt
        )
        SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-a' || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6))),
          id, 1, baseSha, CASE WHEN status = 'promoted' THEN continuationHeadSha ELSE NULL END, NULL,
          COALESCE(activeWorktreePath, ''), COALESCE(activeBranch, destinationBranch),
          CASE WHEN status = 'promoted' THEN 'integrated' ELSE 'active' END,
          CASE WHEN status = 'promoted' THEN COALESCE(promotedAt, updatedAt) ELSE NULL END,
          createdAt, updatedAt
        FROM workspace_lineage_entity`);
      await manager.query(`UPDATE task_revision_entity
        SET workspaceSessionId = (SELECT id FROM workspace_session_entity session WHERE session.lineageId = task_revision_entity.lineageId ORDER BY ordinal DESC LIMIT 1),
            observedStartSha = COALESCE(observedStartSha, baseSha)
        WHERE workspaceSessionId IS NULL`);
      await manager.query(`UPDATE workspace_lineage_entity
        SET activeSessionId = (SELECT id FROM workspace_session_entity session WHERE session.lineageId = workspace_lineage_entity.id AND session.status = 'active' ORDER BY ordinal DESC LIMIT 1)`);
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        WORKSPACE_SESSION_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-and-backfill', entity: 'workspace_session_entity' }),
      ]);
    });
    this.logger.info(`Workspace session migration checked: ${WORKSPACE_SESSION_MIGRATION_ID}`);
  }

  private async addColumn(manager: { query: (sql: string) => Promise<unknown> }, table: string, name: string, definition: string): Promise<void> {
    const tableExists = (await manager.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='${table}'`)) as unknown[];
    if (!tableExists.length) return;
    const columns = new Set(((await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has(name)) await manager.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
  }
}
