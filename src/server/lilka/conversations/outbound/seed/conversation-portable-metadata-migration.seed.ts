import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const CONVERSATION_PORTABLE_METADATA_MIGRATION_ID = '202609190001-conversation-portable-metadata';

@Injectable()
export class ConversationPortableMetadataMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      // Inspect the schema even when the marker exists: an earlier expand-only
      // revision may have added the timestamp before the conflict bookkeeping.
      const columns = new Set(((await manager.query('PRAGMA table_info("conversation_entity")')) as Array<{ name: string }>).map((column) => column.name));
      if (!columns.size) return;
      if (!columns.has('portableMetadataUpdatedAt')) await manager.query('ALTER TABLE "conversation_entity" ADD COLUMN "portableMetadataUpdatedAt" datetime');
      if (!columns.has('portableMetadataBaselineDigest'))
        await manager.query('ALTER TABLE "conversation_entity" ADD COLUMN "portableMetadataBaselineDigest" varchar');
      if (!columns.has('portableMetadataDirty'))
        await manager.query('ALTER TABLE "conversation_entity" ADD COLUMN "portableMetadataDirty" boolean NOT NULL DEFAULT 0');
      if (!columns.has('portableMetadataConflictDigest'))
        await manager.query('ALTER TABLE "conversation_entity" ADD COLUMN "portableMetadataConflictDigest" varchar');
      // Never timestamp old metadata with migration time: an old replica must not win on restart.
      await manager.query('UPDATE "conversation_entity" SET "portableMetadataUpdatedAt" = "updatedAt" WHERE "portableMetadataUpdatedAt" IS NULL');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration (id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        CONVERSATION_PORTABLE_METADATA_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-only', owner: 'conversation-portable-metadata' }),
      ]);
    });
  }
}
