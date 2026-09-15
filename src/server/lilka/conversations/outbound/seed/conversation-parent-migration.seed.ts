import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

export const CONVERSATION_PARENT_MIGRATION_ID = '202609150002-conversation-parent';

/**
 * Adds a `parentConversationId` column so "side chats" (child conversations that
 * carry a snapshot of a parent chat's context) can be linked to and hidden from
 * the main conversation list. New databases get the column from `synchronize`;
 * existing databases are upgraded here (expand-only, nullable, no backfill).
 */
@Injectable()
export class ConversationParentMigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ConversationParentMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [CONVERSATION_PARENT_MIGRATION_ID])) as unknown[];
    if (applied.length) return;

    const tableExists = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='conversation_entity'")) as unknown[];
    if (tableExists.length) {
      const columns = new Set(
        ((await this.dataSource.query('PRAGMA table_info("conversation_entity")')) as Array<{ name: string }>).map((column) => column.name),
      );
      if (!columns.has('parentConversationId')) {
        await this.dataSource.query('ALTER TABLE "conversation_entity" ADD COLUMN "parentConversationId" varchar');
      }
    }

    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      CONVERSATION_PARENT_MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', owner: 'conversation-parent' }),
    ]);
    this.logger.info(`Conversation parent migration applied: ${CONVERSATION_PARENT_MIGRATION_ID}`);
  }
}
