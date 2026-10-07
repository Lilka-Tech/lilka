import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  createSystemOneGraphPreset,
  type LegacyDecisionGraph,
  legacyGraphToSingleDecision,
} from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

const MIGRATION_ID = '202609280001-agent-embedded-decision-graph';

type AgentRow = { id: string; decisionEngineId: string | null; decisionGraph: string | null };
type EngineRow = { id: string; graph: string };

/**
 * Decision Card v2 (Phase C) — materialize the authored graph of each System 1 agent's bound
 * engine DIRECTLY into `agent.decisionGraph`, converted to the single-Decision shape via
 * `legacyGraphToSingleDecision` (Phase A). After this seed the engine is redundant: the agent
 * carries its own embedded Decision. Phase D drops the `decisionEngineId` column / engine
 * entity+route; this seed deliberately touches NEITHER, and does NOT alter any runtime.
 *
 * Conversion policy (engine is the source of authorship):
 * - System 1 agent (its `modelId` maps to a model with `interactionKind = 'choice'`) WITH a
 *   `decisionEngineId` that resolves to an existing engine → parse the engine's saved graph as
 *   RAW JSON (it may still carry pre-Phase-A top-level kinds the new schema rejects), run it
 *   through `legacyGraphToSingleDecision`, and write the result to `agent.decisionGraph` — but
 *   ONLY when the agent does not already hold a valid single-Decision graph. An already-valid
 *   embedded graph is the agent's own authored state and is preserved (no clobber). This is the
 *   "prefer the engine graph when the agent has no valid single-Decision graph yet" policy.
 * - System 1 agent WITHOUT an engine (or whose engine is missing) AND WITHOUT a valid embedded
 *   graph → apply `createSystemOneGraphPreset()` (single-Decision default).
 * - Every write goes through the same conversion/parse guard, so `agent.decisionGraph` is ALWAYS
 *   a valid `DecisionGraphV1` afterwards (fallback to the preset when conversion is infeasible).
 *
 * System 2 (generative) agents are never touched: the update is scoped to `modelId IN (choice
 * models)`. Idempotent: a durable `lilka_schema_migration` marker makes a second run a no-op.
 */
@Injectable()
export class AgentEmbeddedDecisionGraphMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const agentColumns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!agentColumns.length) return;
      // Requires the Phase-earlier `decisionGraph` column and the `decisionEngineId` column to
      // exist; both are added by prior seeds. If either is absent there is nothing to migrate.
      if (!agentColumns.some(({ name }) => name === 'decisionGraph')) return;
      if (!agentColumns.some(({ name }) => name === 'decisionEngineId')) return;

      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;

      // Only System 1 agents: their model has interactionKind = 'choice'.
      const agents = (await manager.query(
        'SELECT id, decisionEngineId, decisionGraph FROM agent_entity WHERE modelId IN (SELECT id FROM model_entity WHERE interactionKind = ?)',
        ['choice'],
      )) as AgentRow[];

      // The engine table may not exist if the engine migration never ran; treat it as empty.
      const engineTable = (await manager.query('PRAGMA table_info("decision_engine_entity")')) as Array<{ name: string }>;
      const engineRepositoryAvailable = engineTable.length > 0;

      let materializedFromEngine = 0;
      let presetApplied = 0;
      let preservedExisting = 0;

      for (const agent of agents) {
        // An already-valid single-Decision embedded graph is the agent's own state → keep it.
        if (this.isValidSingleDecisionGraph(agent.decisionGraph)) {
          preservedExisting += 1;
          continue;
        }

        let nextGraph = createSystemOneGraphPreset();
        let source: 'engine' | 'preset' = 'preset';

        if (agent.decisionEngineId && engineRepositoryAvailable) {
          const engineRows = (await manager.query('SELECT id, graph FROM decision_engine_entity WHERE id = ?', [agent.decisionEngineId])) as EngineRow[];
          const legacy = this.parseLegacyGraph(engineRows[0]?.graph ?? null);
          if (legacy) {
            // legacyGraphToSingleDecision is total: it ALWAYS returns a valid DecisionGraphV1,
            // falling back to the preset internally when a faithful conversion is infeasible.
            nextGraph = legacyGraphToSingleDecision(legacy);
            source = 'engine';
          }
        }

        await manager.query('UPDATE agent_entity SET decisionGraph = ? WHERE id = ?', [JSON.stringify(nextGraph), agent.id]);
        if (source === 'engine') materializedFromEngine += 1;
        else presetApplied += 1;
      }

      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'data', field: 'agent.decisionGraph', materializedFromEngine, presetApplied, preservedExisting }),
      ]);
    });
  }

  /** True when the stored JSON is already a valid single-Decision graph (target shape). */
  private isValidSingleDecisionGraph(raw: string | null): boolean {
    if (!raw) return false;
    try {
      return DecisionGraphV1Schema.safeParse(JSON.parse(raw)).success;
    } catch {
      return false;
    }
  }

  /**
   * Parse the engine's stored graph as a RAW legacy object. We do NOT validate against
   * `DecisionGraphV1Schema` here on purpose: legacy engine graphs may still carry pre-Phase-A
   * top-level kinds (choice/noul/score/group/tool) that the new schema rejects, and it is
   * `legacyGraphToSingleDecision` that converts them. We only require a graph-shaped object
   * with a `nodes` array so the helper can operate.
   */
  private parseLegacyGraph(raw: string | null): LegacyDecisionGraph | null {
    if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      if (!value || typeof value !== 'object') return null;
      if (!Array.isArray((value as { nodes?: unknown }).nodes)) return null;
      return value as LegacyDecisionGraph;
    } catch {
      return null;
    }
  }
}
