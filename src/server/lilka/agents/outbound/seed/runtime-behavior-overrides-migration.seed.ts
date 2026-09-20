import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const RUNTIME_BEHAVIOR_OVERRIDES_MIGRATION_ID = '202609200001-agent-runtime-behavior-overrides';

@Injectable()
export class RuntimeBehaviorOverridesMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      const existing = new Set(columns.map(({ name }) => name));
      if (!existing.has('runtimeProfile')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "runtimeProfile" varchar');
      }
      if (!existing.has('runtimeBehaviorOverrides')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "runtimeBehaviorOverrides" text');
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        RUNTIME_BEHAVIOR_OVERRIDES_MIGRATION_ID,
        JSON.stringify({ columns: ['runtimeProfile', 'runtimeBehaviorOverrides'] }),
      ]);
    });
  }
}
