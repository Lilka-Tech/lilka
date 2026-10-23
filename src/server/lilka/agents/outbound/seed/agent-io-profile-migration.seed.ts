import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const AGENT_IO_PROFILE_MIGRATION_ID = '202610220001-agent-io-profile';

/**
 * Additive migration for the optional specialized-agent `ioProfile` (nullable simple-json text).
 *
 * Existing agents keep `NULL` (legacy behavior) and any already-stored profile is never rewritten, so
 * running it repeatedly preserves customizations. It runs on module init, before bootstrap seeds query agents.
 */
@Injectable()
export class AgentIoProfileMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;
      if (!columns.some(({ name }) => name === 'ioProfile')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "ioProfile" text');
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        AGENT_IO_PROFILE_MIGRATION_ID,
        JSON.stringify({ field: 'agent.ioProfile', nullable: true, default: null }),
      ]);
    });
  }
}
