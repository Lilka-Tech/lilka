import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AGENT_IO_PROFILE_MIGRATION_ID, AgentIoProfileMigrationSeed } from '@/server/lilka/agents/outbound/seed/agent-io-profile-migration.seed';

async function withDatabase(run: (source: DataSource) => Promise<void>) {
  const source = new DataSource({ type: 'sqlite', database: ':memory:' });
  await source.initialize();
  try {
    await run(source);
  } finally {
    await source.destroy();
  }
}

const profile = JSON.stringify({ version: 1, outputContract: { id: 'context-compression', version: 1 } });

it('adds a nullable ioProfile column to an existing database without touching agents, idempotently', () =>
  withDatabase(async (source) => {
    await source.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, name varchar, systemPrompt text)');
    await source.query("INSERT INTO agent_entity VALUES ('legacy','Legacy','custom prompt')");
    const migration = new AgentIoProfileMigrationSeed(source);
    await migration.onModuleInit();
    expect(await source.query('SELECT id, name, systemPrompt, ioProfile FROM agent_entity')).toEqual([
      { id: 'legacy', name: 'Legacy', systemPrompt: 'custom prompt', ioProfile: null },
    ]);
    // A personalized profile is preserved by repeated runs.
    await source.query('UPDATE agent_entity SET ioProfile = ? WHERE id = ?', [profile, 'legacy']);
    await migration.onModuleInit();
    await migration.onModuleInit();
    expect((await source.query('SELECT ioProfile FROM agent_entity'))[0].ioProfile).toBe(profile);
    const columns = (await source.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
    expect(columns.filter(({ name }) => name === 'ioProfile')).toHaveLength(1);
    const records = await source.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [AGENT_IO_PROFILE_MIGRATION_ID]);
    expect(records).toHaveLength(1);
  }));

it('is a no-op on an empty database where the agent table is created later by synchronization', () =>
  withDatabase(async (source) => {
    await new AgentIoProfileMigrationSeed(source).onModuleInit();
    expect(await source.query('PRAGMA table_info("agent_entity")')).toEqual([]);
    await source.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, ioProfile text)');
    await new AgentIoProfileMigrationSeed(source).onModuleInit();
    expect(await source.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [AGENT_IO_PROFILE_MIGRATION_ID])).toHaveLength(1);
  }));

it('heals a stale migration record that has no column', () =>
  withDatabase(async (source) => {
    await source.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY)');
    await source.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
    await source.query("INSERT INTO lilka_schema_migration VALUES (?, CURRENT_TIMESTAMP, '{}')", [AGENT_IO_PROFILE_MIGRATION_ID]);
    await new AgentIoProfileMigrationSeed(source).onModuleInit();
    const columns = (await source.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
    expect(columns.some(({ name }) => name === 'ioProfile')).toBe(true);
  }));
