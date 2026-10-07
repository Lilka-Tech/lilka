import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { tryRefreshSystemOneDecisionGraphLimits } from '@/server/lilka/messages/domain/services/refresh-system-one-decision-graph-limits';
import { usesIntentStepDecisionGraph } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

export const SYSTEM_ONE_SINGLE_QUESTION_MIGRATION_ID = '202610022015-system-one-single-question';

type AgentRow = { id: string; decisionGraph: string | null };

@Injectable()
export class AgentSystemOneSingleQuestionSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!agentColumns.some(({ name }) => name === 'decisionGraph')) return;

      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [SYSTEM_ONE_SINGLE_QUESTION_MIGRATION_ID])) as Array<{
        id: string;
      }>;
      if (applied.length) return;

      const agents = (await manager.query(
        'SELECT id, decisionGraph FROM agent_entity WHERE modelId IN (SELECT id FROM model_entity WHERE interactionKind = ?) AND decisionGraph IS NOT NULL',
        ['choice'],
      )) as AgentRow[];

      let refreshed = 0;
      for (const agent of agents) {
        let raw: unknown;
        try {
          raw = JSON.parse(agent.decisionGraph ?? 'null');
        } catch {
          continue;
        }
        const parsed = DecisionGraphV1Schema.safeParse(raw);
        if (!parsed.success || !usesIntentStepDecisionGraph(parsed.data)) continue;
        const next = tryRefreshSystemOneDecisionGraphLimits(raw);
        if (!next) continue;
        DecisionGraphV1Schema.parse(next);
        await manager.query('UPDATE agent_entity SET decisionGraph = ? WHERE id = ?', [JSON.stringify(next), agent.id]);
        refreshed += 1;
      }

      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        SYSTEM_ONE_SINGLE_QUESTION_MIGRATION_ID,
        JSON.stringify({ kind: 'data', field: 'agent.decisionGraph', refreshed }),
      ]);
    });
  }
}
