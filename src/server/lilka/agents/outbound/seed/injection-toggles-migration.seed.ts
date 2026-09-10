import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const INJECTION_TOGGLES_MIGRATION_ID = '202609100002-agent-injection-toggles';

/**
 * Adds the per-agent context injection toggles (`injectSkillMarkdown`, `injectKnowledgeContext`)
 * to existing agent tables.
 *
 * New databases get the columns from `synchronize`; existing databases are upgraded here. Runs on
 * module init (before onApplicationBootstrap seeds that query agents) so no startup agent query
 * selects a column that does not yet exist. The default `0` (false) preserves the intended
 * behavior: injection is opt-in per agent, so existing agents keep skill.md and knowledge context
 * suppressed until the user turns them on.
 */
@Injectable()
export class InjectionTogglesMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    // Guard on the ACTUAL columns, not just the migration record: a stale record without a
    // column (e.g. after a manual/interrupted change) must still self-heal by adding it.
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      const existing = new Set(columns.map(({ name }) => name));
      if (!existing.has('injectSkillMarkdown')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "injectSkillMarkdown" boolean NOT NULL DEFAULT (0)');
      }
      if (!existing.has('injectKnowledgeContext')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "injectKnowledgeContext" boolean NOT NULL DEFAULT (0)');
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        INJECTION_TOGGLES_MIGRATION_ID,
        JSON.stringify({ columns: ['injectSkillMarkdown', 'injectKnowledgeContext'], default: false }),
      ]);
    });
  }
}
