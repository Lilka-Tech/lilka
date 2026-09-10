import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const ADVISOR_ALLOW_LIST_MIGRATION_ID = '202609100001-agent-advisor-allow-list';

/**
 * Adds the `advisorAgentIds` allow-list column to existing agent tables.
 *
 * New databases get the column from `synchronize`; existing databases are upgraded here.
 * Runs on module init (before onApplicationBootstrap seeds that query agents) so no startup
 * agent query selects a column that does not yet exist. The default `'[]'` keeps existing
 * agents valid (empty allow-list = no restriction, subject to the advisor executor guards).
 */
@Injectable()
export class AdvisorAllowListMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    // Guard on the ACTUAL column, not just the migration record: a stale record without the
    // column (e.g. after a manual/interrupted change) must still self-heal by adding it.
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.some(({ name }) => name === 'advisorAgentIds')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "advisorAgentIds" text NOT NULL DEFAULT \'[]\'');
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        ADVISOR_ALLOW_LIST_MIGRATION_ID,
        JSON.stringify({ column: 'advisorAgentIds', default: '[]' }),
      ]);
    });
  }
}
