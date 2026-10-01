import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createSystemOneGraphPreset, isUpgradableSystemOnePreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

export const ACTION_SURFACE_ENGINE_MIGRATION_ID = '202609300002-agent-default-engine-action-surface';
const MIGRATION_ID = ACTION_SURFACE_ENGINE_MIGRATION_ID;

type AgentRow = { id: string; decisionGraph: string | null };

/**
 * Replaces a previously shipped, never-edited default with the shared Action Surface choice loop.
 * Any graph the user edited is preserved. Idempotent via
 * `lilka_schema_migration`.
 */
@Injectable()
export class AgentDefaultEngineUpgradeSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!agentColumns.some(({ name }) => name === 'decisionGraph')) return;

      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;

      const agents = (await manager.query('SELECT id, decisionGraph FROM agent_entity WHERE decisionGraph IS NOT NULL')) as AgentRow[];
      let upgraded = 0;
      for (const agent of agents) {
        const current = this.parse(agent.decisionGraph);
        if (!current || !isUpgradableSystemOnePreset(current)) continue;
        const next = {
          ...createSystemOneGraphPreset(),
          revision: current.revision + 1,
          defaultResponses: current.defaultResponses,
        };
        await manager.query('UPDATE agent_entity SET decisionGraph = ? WHERE id = ?', [JSON.stringify(next), agent.id]);
        upgraded += 1;
      }

      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({
          kind: 'data',
          field: 'agent.decisionGraph',
          upgraded,
        }),
      ]);
    });
  }

  private parse(raw: string | null) {
    if (!raw) return null;
    try {
      const parsed = DecisionGraphV1Schema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
