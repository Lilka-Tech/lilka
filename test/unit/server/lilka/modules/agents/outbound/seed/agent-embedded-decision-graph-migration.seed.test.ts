import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgentEmbeddedDecisionGraphMigrationSeed } from '@/server/lilka/agents/outbound/seed/agent-embedded-decision-graph-migration.seed';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

/**
 * Phase C — the seed materializes each System 1 agent's engine graph (converted to
 * single-Decision) into `agent.decisionGraph`, applies the preset to engine-less/graph-less
 * System 1 agents, never touches System 2 agents, and is idempotent.
 */
async function createFixtureDataSource(): Promise<DataSource> {
  const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  await dataSource.query('CREATE TABLE model_entity (id varchar PRIMARY KEY NOT NULL, interactionKind varchar NOT NULL)');
  await dataSource.query('CREATE TABLE decision_engine_entity (id varchar PRIMARY KEY NOT NULL, graph text NOT NULL)');
  await dataSource.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY NOT NULL, modelId varchar, decisionEngineId varchar, decisionGraph text)');
  await dataSource.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
  await dataSource.query("INSERT INTO model_entity VALUES ('model-choice', 'choice')");
  await dataSource.query("INSERT INTO model_entity VALUES ('model-generative', 'generative')");
  return dataSource;
}

/** A pre-Phase-A legacy engine graph: top-level choice + tool + terminals (rejected by the new schema). */
function legacyMultiNodeGraph() {
  return {
    version: 1,
    revision: 3,
    entryNodeId: 'q_action',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'q_action',
        kind: 'choice',
        prompt: 'What should happen next?',
        enabled: true,
        order: 0,
        options: [
          { id: 'do_it', description: 'Proceed with the task' },
          { id: 'stop', description: 'Stop the task' },
        ],
        sources: [],
      },
      { id: 'run_tool', kind: 'tool', toolId: 'shell', argumentSource: 'fixed', arguments: {} },
      { id: 'completed', kind: 'terminal', result: 'completed', reason: 'done' },
      { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'stop' },
    ],
    edges: [
      { id: 'e_do', from: 'q_action', port: 'do_it', to: 'run_tool', priority: 0, enabled: true },
      { id: 'e_stop', from: 'q_action', port: 'stop', to: 'blocked', priority: 1, enabled: true },
    ],
    defaultResponses: [],
  };
}

describe('AgentEmbeddedDecisionGraphMigrationSeed', () => {
  it('materializes a legacy engine graph into a valid single-Decision graph, presets engine-less agents, leaves System 2 alone, and is idempotent', async () => {
    const dataSource = await createFixtureDataSource();
    try {
      await dataSource.query("INSERT INTO decision_engine_entity VALUES ('engine-1', ?)", [JSON.stringify(legacyMultiNodeGraph())]);
      // (a) System 1 + legacy multi-node engine, no valid embedded graph yet.
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-engine', 'model-choice', 'engine-1', NULL)");
      // (b) System 1 without engine and without a graph.
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-bare', 'model-choice', NULL, NULL)");
      // (d) System 2 (generative) — must never be touched.
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-gen', 'model-generative', NULL, NULL)");

      const seed = new AgentEmbeddedDecisionGraphMigrationSeed(dataSource);
      await seed.onModuleInit();

      // (a) engine graph materialized as a valid single-Decision graph derived from the engine.
      const [engineAgent] = (await dataSource.query("SELECT decisionGraph FROM agent_entity WHERE id='agent-engine'")) as Array<{ decisionGraph: string }>;
      const engineGraph = JSON.parse(engineAgent.decisionGraph);
      expect(DecisionGraphV1Schema.safeParse(engineGraph).success).toBe(true);
      const topLevelDecisions = engineGraph.nodes.filter((node: { kind: string }) => node.kind === 'decision');
      expect(topLevelDecisions).toHaveLength(1);
      // Derived from the engine: the legacy choice question `q_action` survives as a decision question.
      expect(topLevelDecisions[0].questions.map((q: { id: string }) => q.id)).toContain('q_action');
      // No pre-Phase-A top-level kinds leak through.
      expect(engineGraph.nodes.every((node: { kind: string }) => node.kind === 'decision' || node.kind === 'terminal')).toBe(true);

      // (b) bare System 1 agent gets the preset.
      const [bareAgent] = (await dataSource.query("SELECT decisionGraph FROM agent_entity WHERE id='agent-bare'")) as Array<{ decisionGraph: string }>;
      expect(JSON.parse(bareAgent.decisionGraph)).toEqual(createSystemOneGraphPreset());

      // (d) System 2 agent untouched.
      const [genAgent] = (await dataSource.query("SELECT decisionGraph FROM agent_entity WHERE id='agent-gen'")) as Array<{ decisionGraph: string | null }>;
      expect(genAgent.decisionGraph).toBeNull();

      // Marker recorded.
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202609280001-agent-embedded-decision-graph'")).toHaveLength(1);

      // (c) idempotency: a second run does not change anything.
      const before = (await dataSource.query('SELECT id, decisionGraph FROM agent_entity ORDER BY id')) as Array<Record<string, unknown>>;
      await seed.onModuleInit();
      const after = (await dataSource.query('SELECT id, decisionGraph FROM agent_entity ORDER BY id')) as Array<Record<string, unknown>>;
      expect(after).toEqual(before);
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202609280001-agent-embedded-decision-graph'")).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  });

  it('preserves an agent that already holds a valid single-Decision graph (no clobber)', async () => {
    const dataSource = await createFixtureDataSource();
    try {
      const authored = createSystemOneGraphPreset();
      authored.maxSteps = 7; // a distinguishable, still-valid authored graph
      expect(DecisionGraphV1Schema.safeParse(authored).success).toBe(true);
      await dataSource.query("INSERT INTO decision_engine_entity VALUES ('engine-1', ?)", [JSON.stringify(legacyMultiNodeGraph())]);
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-authored', 'model-choice', 'engine-1', ?)", [JSON.stringify(authored)]);

      const seed = new AgentEmbeddedDecisionGraphMigrationSeed(dataSource);
      await seed.onModuleInit();

      const [row] = (await dataSource.query("SELECT decisionGraph FROM agent_entity WHERE id='agent-authored'")) as Array<{ decisionGraph: string }>;
      expect(JSON.parse(row.decisionGraph)).toEqual(authored);
    } finally {
      await dataSource.destroy();
    }
  });

  it('falls back to the preset for a System 1 agent whose engine id no longer resolves', async () => {
    const dataSource = await createFixtureDataSource();
    try {
      await dataSource.query("INSERT INTO agent_entity VALUES ('agent-dangling', 'model-choice', 'missing-engine', NULL)");
      const seed = new AgentEmbeddedDecisionGraphMigrationSeed(dataSource);
      await seed.onModuleInit();
      const [row] = (await dataSource.query("SELECT decisionGraph FROM agent_entity WHERE id='agent-dangling'")) as Array<{ decisionGraph: string }>;
      expect(JSON.parse(row.decisionGraph)).toEqual(createSystemOneGraphPreset());
    } finally {
      await dataSource.destroy();
    }
  });
});
