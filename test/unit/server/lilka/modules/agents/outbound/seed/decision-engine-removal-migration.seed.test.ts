import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgentEmbeddedDecisionGraphMigrationSeed } from '@/server/lilka/agents/outbound/seed/agent-embedded-decision-graph-migration.seed';
import {
  DECISION_ENGINE_REMOVAL_MIGRATION_ID,
  DecisionEngineRemovalMigrationSeed,
} from '@/server/lilka/agents/outbound/seed/decision-engine-removal-migration.seed';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

/**
 * Phase D — the removal seed drops the obsolete `agent_entity.decisionEngineId` column and the
 * `decision_engine_entity` table AFTER Phase C has materialized every engine graph into the agent.
 * It must guard on the ACTUAL schema (drop only if present), tolerate an already-clean schema,
 * be idempotent on a second run, and record a durable migration marker.
 */

/** Full Phase-D-shaped fixture: agents still carry `decisionEngineId`, the engine table still exists. */
async function createLegacyDataSource(): Promise<DataSource> {
  const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  await dataSource.query('CREATE TABLE model_entity (id varchar PRIMARY KEY NOT NULL, interactionKind varchar NOT NULL)');
  await dataSource.query('CREATE TABLE decision_engine_entity (id varchar PRIMARY KEY NOT NULL, graph text NOT NULL)');
  await dataSource.query(
    'CREATE TABLE agent_entity (id varchar PRIMARY KEY NOT NULL, name varchar NOT NULL, modelId varchar, decisionEngineId varchar, decisionGraph text)',
  );
  return dataSource;
}

describe('DecisionEngineRemovalMigrationSeed', () => {
  it('drops the decisionEngineId column and the engine table, preserving the embedded decisionGraph, and records a marker', async () => {
    const dataSource = await createLegacyDataSource();
    try {
      const authored = createSystemOneGraphPreset();
      await dataSource.query("INSERT INTO decision_engine_entity VALUES ('engine-1', '{}')");
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-1', 'Mapped', 'model-choice', 'engine-1', ?)", [JSON.stringify(authored)]);

      await new DecisionEngineRemovalMigrationSeed(dataSource).onModuleInit();

      const columns = (await dataSource.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      expect(columns.some(({ name }) => name === 'decisionEngineId')).toBe(false);
      // The single source of truth survives the drop.
      const [agent] = (await dataSource.query("SELECT decisionGraph FROM agent_entity WHERE id='agent-1'")) as Array<{ decisionGraph: string }>;
      expect(JSON.parse(agent.decisionGraph)).toEqual(authored);
      // The obsolete engine table is gone.
      const engineTable = (await dataSource.query('PRAGMA table_info("decision_engine_entity")')) as Array<{ name: string }>;
      expect(engineTable).toHaveLength(0);
      // Durable marker recorded.
      expect(await dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [DECISION_ENGINE_REMOVAL_MIGRATION_ID])).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });

  it('is a no-op on an already-clean schema (column and table already absent) and still records the marker', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      // Post-migration shape: no decisionEngineId column, no decision_engine_entity table.
      await dataSource.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY NOT NULL, name varchar NOT NULL, decisionGraph text)');
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-1', 'Clean', '{}')");

      await new DecisionEngineRemovalMigrationSeed(dataSource).onModuleInit();

      const columns = (await dataSource.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      expect(columns.map(({ name }) => name)).toEqual(['id', 'name', 'decisionGraph']);
      expect(await dataSource.query("SELECT name FROM sqlite_master WHERE name = 'decision_engine_entity'")).toHaveLength(0);
      expect(await dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [DECISION_ENGINE_REMOVAL_MIGRATION_ID])).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });

  it('is byte-stable and idempotent on a second run', async () => {
    const dataSource = await createLegacyDataSource();
    try {
      await dataSource.query("INSERT INTO decision_engine_entity VALUES ('engine-1', '{}')");
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-1', 'Mapped', 'model-choice', 'engine-1', '{}')");

      const seed = new DecisionEngineRemovalMigrationSeed(dataSource);
      await seed.onModuleInit();
      const snapshot = async () =>
        JSON.stringify({
          schema: await dataSource.query(
            "SELECT type, name, sql FROM sqlite_master WHERE name IN ('agent_entity', 'decision_engine_entity', 'lilka_schema_migration') ORDER BY name",
          ),
          markers: await dataSource.query('SELECT id FROM lilka_schema_migration ORDER BY id'),
        });
      const first = await snapshot();

      await seed.onModuleInit();
      expect(await snapshot()).toBe(first);
      // Exactly one marker after two runs.
      expect(await dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [DECISION_ENGINE_REMOVAL_MIGRATION_ID])).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });

  it('runs AFTER Phase C so the engine graph is materialized into agent.decisionGraph before the drop', async () => {
    const dataSource = await createLegacyDataSource();
    try {
      await dataSource.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await dataSource.query("INSERT INTO model_entity VALUES ('model-choice', 'choice')");
      // A legacy System 1 agent bound to an engine, with NO embedded graph yet.
      await dataSource.query("INSERT INTO decision_engine_entity VALUES ('engine-1', ?)", [
        JSON.stringify({ version: 1, entryNodeId: 'start', nodes: [{ id: 'start', kind: 'terminal', result: 'completed', reason: 'done' }], edges: [] }),
      ]);
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-1', 'Mapped', 'model-choice', 'engine-1', NULL)");

      // Provider registration order in agents.module.ts: Phase C BEFORE Phase D. Emulate that order.
      await new AgentEmbeddedDecisionGraphMigrationSeed(dataSource).onModuleInit();

      // After Phase C the agent carries a materialized graph (still while decisionEngineId exists).
      const [beforeDrop] = (await dataSource.query("SELECT decisionEngineId, decisionGraph FROM agent_entity WHERE id='agent-1'")) as Array<{
        decisionEngineId: string | null;
        decisionGraph: string | null;
      }>;
      expect(beforeDrop.decisionEngineId).toBe('engine-1');
      expect(beforeDrop.decisionGraph).not.toBeNull();
      const materialized = beforeDrop.decisionGraph as string;

      // Now Phase D drops the column/table; the materialized graph must be untouched.
      await new DecisionEngineRemovalMigrationSeed(dataSource).onModuleInit();

      const columns = (await dataSource.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      expect(columns.some(({ name }) => name === 'decisionEngineId')).toBe(false);
      const [afterDrop] = (await dataSource.query("SELECT decisionGraph FROM agent_entity WHERE id='agent-1'")) as Array<{ decisionGraph: string }>;
      expect(afterDrop.decisionGraph).toBe(materialized);
    } finally {
      await dataSource.destroy();
    }
  });
});
