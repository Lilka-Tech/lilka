import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgentResponseSchema, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentActionSurfaceMigrationSeed } from '@/server/lilka/agents/outbound/seed/agent-action-surface-migration.seed';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';

it('migrates existing agents without replacing state and preserves saved configuration on repeated startup', async () => {
  const source = new DataSource({ type: 'sqlite', database: ':memory:' });
  await source.initialize();
  try {
    await source.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, name varchar)');
    await source.query("INSERT INTO agent_entity VALUES ('agent-1', 'Existing')");
    const migration = new AgentActionSurfaceMigrationSeed(source);
    await migration.onModuleInit();
    expect(await source.query('SELECT * FROM agent_entity')).toEqual([{ id: 'agent-1', name: 'Existing', actionSurface: null }]);
    const config = ActionSurfaceConfigSchema.parse({
      maxActions: 8,
      enabledProviders: ['filesystem'],
    });
    await source.query('UPDATE agent_entity SET actionSurface = ? WHERE id = ?', [JSON.stringify(config), 'agent-1']);
    await migration.onModuleInit();
    expect(JSON.parse((await source.query('SELECT actionSurface FROM agent_entity'))[0].actionSurface)).toEqual(config);
  } finally {
    await source.destroy();
  }
});

it('uses the same bounded configuration contract in API mutation and response', () => {
  const config = ActionSurfaceConfigSchema.parse({});
  expect(
    UpdateAgentSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      actionSurface: config,
    }).actionSurface,
  ).toEqual(config);
  expect(AgentResponseSchema.shape.actionSurface.parse(config)).toEqual(config);
  expect(
    UpdateAgentSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      actionSurface: { maxActions: 80000 },
    }).success,
  ).toBe(false);
});
