import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

export const CONVERSATION_PARENT_HISTORY_ACCESS_MIGRATION_ID = '202610140001-conversation-parent-history-access';

/**
 * Adds a `parentHistoryAccess` column so a subagent (child conversation) records
 * whether it was created with access to the parent's message history. New
 * databases get the column from `synchronize`; existing databases are upgraded
 * here (expand-only, non-null with a default of 1/true to preserve the legacy
 * side-chat behavior, where the parent transcript was always injected).
 */
@Injectable()
export class ConversationParentHistoryAccessMigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ConversationParentHistoryAccessMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [
      CONVERSATION_PARENT_HISTORY_ACCESS_MIGRATION_ID,
    ])) as unknown[];
    if (applied.length) return;

    const tableExists = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='conversation_entity'")) as unknown[];
    if (tableExists.length) {
      const columns = new Set(
        ((await this.dataSource.query('PRAGMA table_info("conversation_entity")')) as Array<{ name: string }>).map((column) => column.name),
      );
      if (!columns.has('parentHistoryAccess')) {
        await this.dataSource.query('ALTER TABLE "conversation_entity" ADD COLUMN "parentHistoryAccess" boolean NOT NULL DEFAULT 1');
      }
    }

    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      CONVERSATION_PARENT_HISTORY_ACCESS_MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', owner: 'conversation-parent-history-access' }),
    ]);
    this.logger.info(`Conversation parentHistoryAccess migration applied: ${CONVERSATION_PARENT_HISTORY_ACCESS_MIGRATION_ID}`);
  }
}
