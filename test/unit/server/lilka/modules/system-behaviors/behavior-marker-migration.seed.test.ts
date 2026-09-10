import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { SystemBehaviorMigrationSeed } from '@/server/lilka/system-behaviors/outbound/seed/system-behavior-migration.seed';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('SystemBehaviorMigrationSeed.addBehaviorMarkerColumns', () => {
  it('adds a nullable behaviorKey column + index to agent/agency/trigger idempotently', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, name varchar)');
      await dataSource.query('CREATE TABLE agency_entity (id varchar PRIMARY KEY, name varchar)');
      await dataSource.query('CREATE TABLE trigger_entity (id varchar PRIMARY KEY, name varchar)');
      await dataSource.query("INSERT INTO agent_entity VALUES ('a1','Agent')");
      await dataSource.query("INSERT INTO agency_entity VALUES ('ag1','Agency')");
      await dataSource.query("INSERT INTO trigger_entity VALUES ('t1','Trigger')");

      const seed = new SystemBehaviorMigrationSeed(dataSource, createPinoLoggerMock() as never);
      // Run twice to prove idempotency.
      await seed.addBehaviorMarkerColumns();
      await seed.addBehaviorMarkerColumns();

      for (const table of ['agent_entity', 'agency_entity', 'trigger_entity']) {
        const columns = (await dataSource.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>;
        expect(columns.map((column) => column.name)).toContain('behaviorKey');
        const indexes = (await dataSource.query(`PRAGMA index_list("${table}")`)) as Array<{ name: string }>;
        expect(indexes.some((index) => index.name === `IDX_${table}_behaviorKey`)).toBe(true);
      }

      // Existing rows keep a null marker; the column is nullable.
      const agent = (await dataSource.query("SELECT behaviorKey FROM agent_entity WHERE id='a1'")) as Array<{ behaviorKey: string | null }>;
      expect(agent[0]?.behaviorKey ?? null).toBeNull();
    } finally {
      await dataSource.destroy();
    }
  });
});
