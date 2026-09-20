import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const COGNITIVE_RUNTIME_MIGRATION_ID = '202609181400-cognitive-runtime';

@Injectable()
export class CognitiveRuntimeMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );

    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(`
        CREATE TABLE IF NOT EXISTS "decision_model_entity" (
          "id" varchar PRIMARY KEY NOT NULL,
          "name" varchar NOT NULL,
          "backendKind" varchar NOT NULL,
          "externalModelId" varchar NOT NULL,
          "supportsSpeculativeFanOut" boolean NOT NULL DEFAULT (1),
          "providerId" varchar,
          "config" text
        )
      `);

      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      const existing = new Set(agentColumns.map(({ name }) => name));
      if (!existing.has('executionStrategy')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "executionStrategy" varchar');
      }
      if (!existing.has('decisionModelId')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "decisionModelId" varchar');
      }
      if (!existing.has('decisionMode')) {
        await manager.query(`ALTER TABLE "agent_entity" ADD COLUMN "decisionMode" varchar NOT NULL DEFAULT 'none'`);
      }
      if (!existing.has('decisionPolicy')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "decisionPolicy" text');
      }

      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        COGNITIVE_RUNTIME_MIGRATION_ID,
        JSON.stringify({
          table: 'decision_model_entity',
          agentColumns: ['executionStrategy', 'decisionModelId', 'decisionMode', 'decisionPolicy'],
        }),
      ]);
    });
  }
}
