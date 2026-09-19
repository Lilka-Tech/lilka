import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { CognitiveRuntimeMigrationSeed } from '@/server/lilka/cognitive-runtime/outbound/seed/cognitive-runtime-migration.seed';

it('upgrades existing agents with a nullable strategy and preserves values on repeated migration (CRP-17)', async () => {
  const source = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await source.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, decisionModelId varchar, decisionMode varchar, decisionPolicy text)');
    await source.query("INSERT INTO agent_entity (id, decisionMode) VALUES ('legacy', 'none')");
    const migration = new CognitiveRuntimeMigrationSeed(source);
    await migration.onModuleInit();
    expect(await source.query('SELECT executionStrategy, decisionMode FROM agent_entity')).toEqual([{ executionStrategy: null, decisionMode: 'none' }]);
    await source.query("UPDATE agent_entity SET executionStrategy = 'system_1_first'");
    await migration.onModuleInit();
    expect(await source.query('SELECT executionStrategy FROM agent_entity')).toEqual([{ executionStrategy: 'system_1_first' }]);
    const columns = await source.query('PRAGMA table_info(agent_entity)');
    expect(columns.filter((column: { name: string }) => column.name === 'executionStrategy')).toHaveLength(1);
  } finally {
    await source.destroy();
  }
});
