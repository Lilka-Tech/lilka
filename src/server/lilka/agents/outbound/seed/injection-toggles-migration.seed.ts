import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const INJECTION_TOGGLES_MIGRATION_ID = '202609100002-agent-injection-toggles';
/** Second-pass migration: flips every injection toggle to TRUE (opt-out) for new and existing agents. */
export const INJECTION_TOGGLES_DEFAULT_TRUE_MIGRATION_ID = '202609270001-agent-injection-toggles-default-true';

const INJECTION_COLUMNS = ['injectSkillMarkdown', 'injectKnowledgeContext', 'injectProjectMemory', 'injectUserMemory'] as const;

/**
 * Adds the per-agent context injection toggles and keeps them consistent.
 *
 * New databases get the columns from `synchronize`; existing databases are upgraded here. Runs on
 * module init (before onApplicationBootstrap seeds that query agents) so no startup agent query
 * selects a column that does not yet exist.
 *
 * Injection is opt-out: every toggle defaults to `1` (true). Skill.md, Knowledge context, project
 * memory and user memory are all injected unless the user turns them off. A one-time backfill flips
 * pre-existing agents (which may still hold the legacy `0` default for skill/knowledge) to `1`.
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
      for (const column of INJECTION_COLUMNS) {
        if (!existing.has(column)) {
          await manager.query(`ALTER TABLE "agent_entity" ADD COLUMN "${column}" boolean NOT NULL DEFAULT (1)`);
        }
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        INJECTION_TOGGLES_MIGRATION_ID,
        JSON.stringify({ columns: [...INJECTION_COLUMNS], default: true }),
      ]);
      // One-time opt-out backfill: pre-existing agents created under the legacy opt-in default
      // still hold `0` for skill/knowledge. Flip every toggle to `1` once so injection is on by
      // default for all agents. Guarded by its own migration id so it runs exactly once.
      const backfilled = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [INJECTION_TOGGLES_DEFAULT_TRUE_MIGRATION_ID])) as Array<{
        id: string;
      }>;
      if (!backfilled.length) {
        await manager.query(`UPDATE "agent_entity" SET ${INJECTION_COLUMNS.map((column) => `"${column}" = 1`).join(', ')}`);
        await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
          INJECTION_TOGGLES_DEFAULT_TRUE_MIGRATION_ID,
          JSON.stringify({ columns: [...INJECTION_COLUMNS], backfill: true }),
        ]);
      }
    });
  }
}
