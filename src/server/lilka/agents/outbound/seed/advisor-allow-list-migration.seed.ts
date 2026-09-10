import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const ADVISOR_ALLOW_LIST_MIGRATION_ID = '202609100001-agent-advisor-allow-list';

/**
 * Adds the `advisorAgentIds` allow-list column to existing agent tables.
 *
 * New databases get the column from `synchronize`; existing databases are upgraded
 * here. The default `'[]'` keeps existing agents valid (empty allow-list = no
 * restriction, subject to the advisor executor guards).
 */
@Injectable()
export class AdvisorAllowListMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [ADVISOR_ALLOW_LIST_MIGRATION_ID])) as unknown[];
    if (applied.length > 0) return;
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.some(({ name }) => name === 'advisorAgentIds')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "advisorAgentIds" text NOT NULL DEFAULT \'[]\'');
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        ADVISOR_ALLOW_LIST_MIGRATION_ID,
        JSON.stringify({ column: 'advisorAgentIds', default: '[]' }),
      ]);
    });
  }
}
