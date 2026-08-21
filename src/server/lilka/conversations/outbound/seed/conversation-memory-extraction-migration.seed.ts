import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

export const CONVERSATION_MEMORY_EXTRACTION_MIGRATION_ID = '202608210001-conversation-memory-extraction-status';

@Injectable()
export class ConversationMemoryExtractionMigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ConversationMemoryExtractionMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [
      CONVERSATION_MEMORY_EXTRACTION_MIGRATION_ID,
    ])) as unknown[];
    if (applied.length) return;

    await this.addColumn('memoryExtractionStatus', "varchar NOT NULL DEFAULT 'idle'");
    await this.addColumn('memoryExtractionAttemptedAt', 'datetime');
    await this.addColumn('memoryExtractionSourceUpdatedAt', 'datetime');
    await this.addColumn('memoryExtractionError', 'text');
    await this.addColumn('memoryExtractionSummary', 'text');
    await this.addColumn('memoryExtractionPolicyVersion', 'varchar');
    await this.addColumn('memoryExtractionProfileId', 'varchar');
    await this.addColumn('memoryExtractionProfileVersion', 'integer');
    await this.dataSource.query('CREATE INDEX IF NOT EXISTS idx_conversation_memory_extraction_status ON conversation_entity(memoryExtractionStatus)');
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      CONVERSATION_MEMORY_EXTRACTION_MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', owner: 'conversation-memory-extraction' }),
    ]);
    this.logger.info(`Conversation memory extraction migration applied: ${CONVERSATION_MEMORY_EXTRACTION_MIGRATION_ID}`);
  }

  private async addColumn(name: string, definition: string): Promise<void> {
    const tableExists = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='conversation_entity'")) as unknown[];
    if (!tableExists.length) return;
    const columns = new Set(
      ((await this.dataSource.query('PRAGMA table_info("conversation_entity")')) as Array<{ name: string }>).map((column) => column.name),
    );
    if (!columns.has(name)) await this.dataSource.query(`ALTER TABLE "conversation_entity" ADD COLUMN "${name}" ${definition}`);
  }
}
