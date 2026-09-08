import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const MEMORY_CURATION_SCHEMA_MIGRATION_ID = '202609050002-dual-memory-curation';

@Injectable()
export class MemoryCurationSchemaMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MEMORY_CURATION_SCHEMA_MIGRATION_ID]);
    if (applied.length) return;
    await runSerializedTransaction(this.dataSource, async (manager) => {
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MEMORY_CURATION_SCHEMA_MIGRATION_ID])).length) return;
      await manager.query(
        'CREATE TABLE IF NOT EXISTS "memory_curation_write_entity" ("id" varchar PRIMARY KEY NOT NULL, "taskId" varchar NOT NULL, "triggerExecutionId" varchar NOT NULL, "backend" varchar NOT NULL, "scopeType" varchar NOT NULL, "operation" varchar NOT NULL, "requestHash" varchar NOT NULL, "status" varchar NOT NULL, "result" text, "error" text, "createdAt" datetime NOT NULL DEFAULT (datetime(\'now\')), "updatedAt" datetime NOT NULL DEFAULT (datetime(\'now\')))',
      );
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS "IDX_memory_curation_write_idempotency" ON "memory_curation_write_entity" ("taskId", "requestHash")',
      );
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MEMORY_CURATION_SCHEMA_MIGRATION_ID,
        JSON.stringify({ dualMemory: true, idempotentWrites: true }),
      ]);
    });
  }
}
