import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const AGENT_CAPABILITY_MODE_PROGRESSIVE_ONLY_MIGRATION_ID = '202610090001-agent-capability-mode-progressive-only';

const PROGRESSIVE = AgentCapabilityMode.DISCOVERY;

/**
 * One-time backfill: Lilka only supports discovery/progressive capability modes.
 * Forces every agent row to progressive for tools, skills and MCPs.
 */
@Injectable()
export class AgentCapabilityModeMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;

      await manager.query(
        'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
      );

      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ? LIMIT 1', [
        AGENT_CAPABILITY_MODE_PROGRESSIVE_ONLY_MIGRATION_ID,
      ])) as Array<{ id: string }>;
      if (applied.length) return;

      await manager.query(
        `UPDATE "agent_entity"
         SET "toolUseMode" = ?, "skillUseMode" = ?, "mcpUseMode" = ?
         WHERE "toolUseMode" != ? OR "skillUseMode" != ? OR "mcpUseMode" != ?`,
        [PROGRESSIVE, PROGRESSIVE, PROGRESSIVE, PROGRESSIVE, PROGRESSIVE, PROGRESSIVE],
      );

      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        AGENT_CAPABILITY_MODE_PROGRESSIVE_ONLY_MIGRATION_ID,
        JSON.stringify({ toolUseMode: PROGRESSIVE, skillUseMode: PROGRESSIVE, mcpUseMode: PROGRESSIVE }),
      ]);
    });
  }
}
