import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const MIGRATION_ID = '202609270001-engine-default-responses';

type AgentRow = { id: string; decisionEngineId: string | null; defaultResponses: string | null; decisionGraph: string | null };
type EngineRow = { id: string; graph: string };

/** Merges legacy responses into the graph's list, deduplicating by id (existing entries win). */
export function mergeDefaultResponses(existing: AgentDefaultResponse[] | undefined, incoming: AgentDefaultResponse[]): AgentDefaultResponse[] {
  const merged = [...(existing ?? [])];
  const seen = new Set(merged.map((response) => response.id));
  for (const response of incoming) {
    if (seen.has(response.id)) continue;
    seen.add(response.id);
    merged.push(response);
  }
  return merged.slice(0, 16);
}

/**
 * Moves the legacy per-agent `defaultResponses` into the DecisionGraphV1 that now owns them. For
 * every agent that has ready-made responses AND is bound to a Workshop engine, the responses are
 * merged (deduplicated by id) into the engine's saved graph and into the agent's snapshotted
 * `decisionGraph`. The legacy `agent.defaultResponses` column is intentionally preserved for
 * retrocompatibility; the runtime now reads `graph.defaultResponses` first and falls back to it.
 */
@Injectable()
export class EngineDefaultResponsesMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!agentColumns.length) return;
      const engineTable = (await manager.query('PRAGMA table_info("decision_engine_entity")')) as Array<{ name: string }>;
      if (!engineTable.length) return;
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;

      const agents = (await manager.query(
        'SELECT id, decisionEngineId, defaultResponses, decisionGraph FROM agent_entity WHERE decisionEngineId IS NOT NULL AND defaultResponses IS NOT NULL',
      )) as AgentRow[];
      let migratedAgents = 0;
      const touchedEngines = new Set<string>();
      for (const agent of agents) {
        const responses = this.parseResponses(agent.defaultResponses);
        if (!responses.length) continue;
        const engineRows = (await manager.query('SELECT id, graph FROM decision_engine_entity WHERE id = ?', [agent.decisionEngineId])) as EngineRow[];
        const engine = engineRows[0];
        if (engine) {
          const engineGraph = this.parseGraph(engine.graph);
          if (engineGraph) {
            engineGraph.defaultResponses = mergeDefaultResponses(engineGraph.defaultResponses, responses);
            await manager.query('UPDATE decision_engine_entity SET graph = ? WHERE id = ?', [JSON.stringify(engineGraph), engine.id]);
            touchedEngines.add(engine.id);
          }
        }
        const agentGraph = this.parseGraph(agent.decisionGraph);
        if (agentGraph) {
          agentGraph.defaultResponses = mergeDefaultResponses(agentGraph.defaultResponses, responses);
          await manager.query('UPDATE agent_entity SET decisionGraph = ? WHERE id = ?', [JSON.stringify(agentGraph), agent.id]);
        }
        migratedAgents += 1;
      }

      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'data', field: 'graph.defaultResponses', migratedAgents, migratedEngines: touchedEngines.size }),
      ]);
    });
  }

  private parseResponses(raw: string | null): AgentDefaultResponse[] {
    if (!raw) return [];
    try {
      const value = JSON.parse(raw);
      return Array.isArray(value) ? (value as AgentDefaultResponse[]) : [];
    } catch {
      return [];
    }
  }

  private parseGraph(raw: string | null): (DecisionGraphV1 & { defaultResponses?: AgentDefaultResponse[] }) | null {
    if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      return value && typeof value === 'object' ? (value as DecisionGraphV1) : null;
    } catch {
      return null;
    }
  }
}
