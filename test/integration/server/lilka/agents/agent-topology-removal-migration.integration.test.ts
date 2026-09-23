import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  AGENT_TOPOLOGY_REMOVAL_MIGRATION_ID,
  AgentTopologyRemovalMigrationSeed,
  REMOVED_AGENT_TOPOLOGY_COLUMNS,
} from '@/server/lilka/agents/outbound/seed/agent-topology-removal-migration.seed';
import { AGENT_RUNTIME_CONFIGURATION_MIGRATION_ID } from '@/server/lilka/agents/outbound/seed/execution-sequence-migration.seed';

async function database(withProvenance = true) {
  const source = new DataSource({ type: 'sqlite', database: ':memory:' });
  await source.initialize();
  await source.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
  await source.query(
    "CREATE TABLE agent_entity (id varchar PRIMARY KEY NOT NULL, name varchar NOT NULL, executionSequence text NOT NULL DEFAULT '[]', toolUseMode varchar NOT NULL DEFAULT 'direct', cognitivePolicy text, runtimeProfile varchar, runtimeBehaviorOverrides text, executionStrategy varchar, decisionModelId varchar, decisionMode varchar NOT NULL DEFAULT 'none', decisionPolicy text)",
  );
  await source.query(
    'INSERT INTO agent_entity(id, name, executionSequence, toolUseMode, cognitivePolicy, runtimeProfile, executionStrategy) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ['agent-1', 'Mapped', '[{"type":"model","id":"model-1"}]', 'progressive', '{"routes":{}}', 'custom', 'system_2_only'],
  );
  if (withProvenance)
    await source.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      AGENT_RUNTIME_CONFIGURATION_MIGRATION_ID,
      JSON.stringify({ version: 1, reports: [{ agentId: 'agent-1' }] }),
    ]);
  return source;
}

describe('AgentTopologyRemovalMigrationSeed', () => {
  it('rebuilds SQLite only after provenance and preserves mapped Engine and Harness state', async () => {
    const source = await database();
    const migration = new AgentTopologyRemovalMigrationSeed(source);
    await migration.runPostListenBootstrap();
    const columns = (await source.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
    expect(columns.map(({ name }) => name)).toEqual(['id', 'name', 'executionSequence', 'toolUseMode']);
    expect(await source.query('SELECT * FROM agent_entity')).toEqual([
      { id: 'agent-1', name: 'Mapped', executionSequence: '[{"type":"model","id":"model-1"}]', toolUseMode: 'progressive' },
    ]);
    expect((await source.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [AGENT_TOPOLOGY_REMOVAL_MIGRATION_ID])).length).toBe(1);
    await source.destroy();
  });

  it('is byte-stable on a second run', async () => {
    const source = await database();
    const migration = new AgentTopologyRemovalMigrationSeed(source);
    await migration.runPostListenBootstrap();
    const first = JSON.stringify(
      await source.query("SELECT type, name, sql FROM sqlite_master WHERE name IN ('agent_entity', 'lilka_schema_migration') ORDER BY name"),
    );
    await migration.runPostListenBootstrap();
    expect(
      JSON.stringify(await source.query("SELECT type, name, sql FROM sqlite_master WHERE name IN ('agent_entity', 'lilka_schema_migration') ORDER BY name")),
    ).toBe(first);
    await source.destroy();
  });

  it('refuses to discard legacy columns without T19 provenance', async () => {
    const source = await database(false);
    await expect(new AgentTopologyRemovalMigrationSeed(source).runPostListenBootstrap()).rejects.toThrow(
      'Agent topology removal requires completed runtime migration provenance',
    );
    const columns = (await source.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
    expect(REMOVED_AGENT_TOPOLOGY_COLUMNS.every((name) => columns.some((column) => column.name === name))).toBe(true);
    await source.destroy();
  });

  it('rebuilds while foreign key enforcement is on and a child table references agent_entity', async () => {
    const source = await database();
    await source.query('PRAGMA foreign_keys=ON');
    // A child table with a foreign key to agent_entity is what made DROP TABLE fail.
    await source.query(
      'CREATE TABLE task_entity (id varchar PRIMARY KEY NOT NULL, agentId varchar, FOREIGN KEY ("agentId") REFERENCES "agent_entity" ("id") ON DELETE CASCADE)',
    );
    await source.query('INSERT INTO task_entity(id, agentId) VALUES (?, ?)', ['task-1', 'agent-1']);

    await new AgentTopologyRemovalMigrationSeed(source).runPostListenBootstrap();

    const columns = (await source.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
    expect(columns.map(({ name }) => name)).toEqual(['id', 'name', 'executionSequence', 'toolUseMode']);
    // FK enforcement must be restored and the referenced row must survive the rebuild.
    expect(await source.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    expect(await source.query('PRAGMA foreign_key_check')).toEqual([]);
    expect(await source.query('SELECT agentId FROM task_entity')).toEqual([{ agentId: 'agent-1' }]);
    expect((await source.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [AGENT_TOPOLOGY_REMOVAL_MIGRATION_ID])).length).toBe(1);
    await source.destroy();
  });
});
