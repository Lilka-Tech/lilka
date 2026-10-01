import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ACTION_SURFACE_ENGINE_MIGRATION_ID, AgentDefaultEngineUpgradeSeed } from '@/server/lilka/agents/outbound/seed/agent-default-engine-upgrade.seed';
import { createShippedConcretePreset } from '@/server/lilka/messages/domain/services/system-one-shipped-presets';

it('upgrades an untouched earlier default even when its old migration is applied, preserving customized graphs and idempotence', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [],
  }).initialize();
  try {
    await db.query('CREATE TABLE agent_entity(id text PRIMARY KEY, decisionGraph text)');
    await db.query('CREATE TABLE lilka_schema_migration(id text PRIMARY KEY, appliedAt datetime, metadata text)');
    await db.query('INSERT INTO lilka_schema_migration VALUES (?, CURRENT_TIMESTAMP, NULL)', ['202609290003-agent-default-engine-concrete-calls']);
    const earlier = createShippedConcretePreset();
    const decision = earlier.nodes.find((node) => node.kind === 'decision')!;
    if (decision.kind === 'decision' && decision.assembly?.toolPlans?.[0])
      (decision.assembly.toolPlans[0] as unknown as { autoArguments: boolean }).autoArguments = true;
    const custom = structuredClone(earlier);
    custom.revision = 7;
    const customDecision = custom.nodes.find((node) => node.kind === 'decision');
    if (customDecision?.kind === 'decision' && customDecision.assembly)
      customDecision.assembly.routes = [
        {
          id: 'user-route',
          when: { kind: 'all', conditions: [] },
          to: 'deliver_result',
        },
      ] as never;
    await db.query('INSERT INTO agent_entity VALUES (?, ?)', ['default', JSON.stringify(earlier)]);
    await db.query('INSERT INTO agent_entity VALUES (?, ?)', ['custom', JSON.stringify(custom)]);
    const promptEdited = structuredClone(earlier);
    const promptNode = promptEdited.nodes.find((node) => node.kind === 'decision');
    if (promptNode?.kind === 'decision') promptNode.prompt = 'My custom request';
    const targetEdited = structuredClone(earlier);
    targetEdited.edges[0].to = 'blocked';
    const budgetEdited = structuredClone(earlier);
    budgetEdited.maxSteps = 99;
    const edited = { prompt: promptEdited, target: targetEdited, budget: budgetEdited };
    for (const [id, graph] of Object.entries(edited)) await db.query('INSERT INTO agent_entity VALUES (?, ?)', [id, JSON.stringify(graph)]);

    const migration = new AgentDefaultEngineUpgradeSeed(db);
    await migration.onModuleInit();
    const first = await db.query('SELECT * FROM agent_entity ORDER BY id');
    expect(JSON.parse(first.find((row: { id: string }) => row.id === 'default').decisionGraph).revision).toBe(earlier.revision + 1);
    expect(JSON.parse(first.find((row: { id: string }) => row.id === 'custom').decisionGraph)).toEqual(custom);
    for (const [id, graph] of Object.entries(edited)) expect(JSON.parse(first.find((row: { id: string }) => row.id === id).decisionGraph)).toEqual(graph);

    await migration.onModuleInit();
    expect(await db.query('SELECT * FROM agent_entity ORDER BY id')).toEqual(first);
    expect(await db.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [ACTION_SURFACE_ENGINE_MIGRATION_ID])).toHaveLength(1);
  } finally {
    await db.destroy();
  }
});
