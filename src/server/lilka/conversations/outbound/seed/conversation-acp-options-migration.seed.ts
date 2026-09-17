import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

export const CONVERSATION_ACP_OPTIONS_MIGRATION_ID = '202609150001-conversation-acp-options';

/**
 * Adds a per-conversation `acpOptions` column so ACP config-option selections (model, reasoning
 * effort, context window, mode, …) are independent per chat instead of shared on the agent.
 */
@Injectable()
export class ConversationAcpOptionsMigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ConversationAcpOptionsMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [CONVERSATION_ACP_OPTIONS_MIGRATION_ID])) as unknown[];
    if (applied.length) return;

    const tableExists = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='conversation_entity'")) as unknown[];
    if (tableExists.length) {
      const columns = new Set(
        ((await this.dataSource.query('PRAGMA table_info("conversation_entity")')) as Array<{ name: string }>).map((column) => column.name),
      );
      if (!columns.has('acpOptions')) {
        await this.dataSource.query('ALTER TABLE "conversation_entity" ADD COLUMN "acpOptions" text');
      }
    }

    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      CONVERSATION_ACP_OPTIONS_MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', owner: 'conversation-acp-options' }),
    ]);
    this.logger.info(`Conversation ACP options migration applied: ${CONVERSATION_ACP_OPTIONS_MIGRATION_ID}`);
  }
}
