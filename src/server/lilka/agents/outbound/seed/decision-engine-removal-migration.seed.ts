import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const DECISION_ENGINE_REMOVAL_MIGRATION_ID = '202609280002-decision-engine-removal';

/**
 * Decision Card v2 (Phase D) — remove the Workshop "Engine" resource now that `agent.decisionGraph`
 * is the single source of truth. Phase C's `agent-embedded-decision-graph-migration.seed.ts` has
 * already materialized every System 1 engine graph into the owning agent, so the engine entity and
 * the `agent.decisionEngineId` foreign key are dead data.
 *
 * This migration:
 * - Drops the obsolete `agent_entity.decisionEngineId` column (only if it still exists).
 * - Drops the obsolete `decision_engine_entity` table (only if it still exists).
 *
 * Idempotent on two levels: it guards on the ACTUAL schema (PRAGMA / table existence) so a stale
 * migration record still self-heals, and it records a durable `lilka_schema_migration` marker so a
 * second run is a no-op. Runs on module init (before onApplicationBootstrap seeds that query
 * agents), so no startup query selects a column that no longer exists.
 */
@Injectable()
export class DecisionEngineRemovalMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      const droppedColumn = agentColumns.some(({ name }) => name === 'decisionEngineId');
      if (droppedColumn) {
        // SQLite supports DROP COLUMN since 3.35; the bundled runtime is well past that.
        await manager.query('ALTER TABLE "agent_entity" DROP COLUMN "decisionEngineId"');
      }

      await manager.query('DROP TABLE IF EXISTS "decision_engine_entity"');

      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        DECISION_ENGINE_REMOVAL_MIGRATION_ID,
        JSON.stringify({ droppedColumn: droppedColumn ? 'agent_entity.decisionEngineId' : null, droppedTable: 'decision_engine_entity' }),
      ]);
    });
  }
}
