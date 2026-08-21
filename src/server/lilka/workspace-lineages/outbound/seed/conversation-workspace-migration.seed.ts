import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

export const CONVERSATION_WORKSPACE_MIGRATION_ID = '202608200003-conversation-owned-workspaces';

/** Expand-only compatibility migration for existing local SQLite databases. */
@Injectable()
export class ConversationWorkspaceMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ConversationWorkspaceMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [CONVERSATION_WORKSPACE_MIGRATION_ID])) as unknown[];
    if (applied.length) return;
    await this.addColumn('conversation_entity', 'workspaceLineageId', 'varchar');
    await this.addColumn('workspace_lineage_entity', 'rootConversationId', 'varchar');
    await this.dataSource.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_lineage_root_conversation ON workspace_lineage_entity(rootConversationId) WHERE rootConversationId IS NOT NULL',
    );
    await this.dataSource.query('CREATE INDEX IF NOT EXISTS idx_conversation_workspace_lineage ON conversation_entity(workspaceLineageId)');
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      CONVERSATION_WORKSPACE_MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', owner: 'conversation', legacyRootTaskPreserved: true }),
    ]);
    this.logger.info(`Conversation workspace migration checked: ${CONVERSATION_WORKSPACE_MIGRATION_ID}`);
  }

  private async addColumn(table: string, name: string, definition: string): Promise<void> {
    const tableExists = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [table])) as unknown[];
    if (!tableExists.length) return;
    const columns = new Set(((await this.dataSource.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has(name)) await this.dataSource.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
  }
}
