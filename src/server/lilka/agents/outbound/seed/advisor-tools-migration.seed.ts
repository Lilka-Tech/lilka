import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const ADVISOR_TOOLS_MIGRATION_ID = '202609100002-advisor-per-agent-tools';

/**
 * Migrates the advisor feature from a per-agent allow-list (`agent_entity.advisorAgentIds`) to
 * per-advisor synthetic tools governed by `tool_call_permission` rows of kind `advisor`.
 *
 * - Adds the `advisorAgentId` column to `tool_call_permission` (advisor target for kind=advisor).
 * - Drops the obsolete `agent_entity.advisorAgentIds` column. This is v0: the old allow-list is
 *   discarded (no backfill) per product decision.
 *
 * New databases get the shape from `synchronize`; existing databases are upgraded here on module
 * init (before onApplicationBootstrap seeds that query agents/permissions), so no startup query
 * selects a column that does not yet exist. Guards on ACTUAL columns (not just the migration
 * record) so a stale record still self-heals.
 */
@Injectable()
export class AdvisorToolsMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const permissionColumns = (await manager.query('PRAGMA table_info("tool_call_permission")')) as Array<{ name: string }>;
      // The table only exists after synchronize; guard so this is safe on a truly fresh DB too.
      if (permissionColumns.length > 0 && !permissionColumns.some(({ name }) => name === 'advisorAgentId')) {
        await manager.query('ALTER TABLE "tool_call_permission" ADD COLUMN "advisorAgentId" uuid');
      }

      if (permissionColumns.length > 0 && !permissionColumns.some(({ name }) => name === 'advisorPolicy')) {
        await manager.query('ALTER TABLE "tool_call_permission" ADD COLUMN "advisorPolicy" text');
      }

      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (agentColumns.some(({ name }) => name === 'advisorAgentIds')) {
        // SQLite supports DROP COLUMN since 3.35; the bundled runtime is well past that.
        await manager.query('ALTER TABLE "agent_entity" DROP COLUMN "advisorAgentIds"');
      }

      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        ADVISOR_TOOLS_MIGRATION_ID,
        JSON.stringify({ added: 'tool_call_permission.advisorAgentId', dropped: 'agent_entity.advisorAgentIds' }),
      ]);
    });
  }
}
