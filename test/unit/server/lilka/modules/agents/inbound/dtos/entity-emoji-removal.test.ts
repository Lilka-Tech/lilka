import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { CreateAgencySchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import { EntityEmojiRemovalSeed } from '@/server/lilka/agents/outbound/seed/entity-emoji-removal.seed';
import { AgencySnapshotSchema, AgentSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it('accepts legacy entity emoji in strict Harness snapshots but never exports it or alters user text', () => {
  const agent = AgentSnapshotSchema.parse({
    ref: 'agent:test',
    name: 'My 🚀 agent',
    description: 'Custom 😊 description',
    emoji: '🤖',
    systemPrompt: 'Respond in português 🤝',
  });
  expect(agent).not.toHaveProperty('emoji');
  expect(agent.name).toBe('My 🚀 agent');
  expect(agent.systemPrompt).toBe('Respond in português 🤝');
  expect(() => AgentSnapshotSchema.parse({ ...agent, unexpected: true })).toThrow();
  const agency = AgencySnapshotSchema.parse({
    ref: 'agency:test',
    name: 'Agency 🚀',
    description: 'Owned text',
    emoji: '🤖',
    entryStepRef: null,
    versions: [{ version: 1, snapshotJson: { name: 'Custom 🚀', emoji: 'X' }, isCurrent: true }],
  });
  expect(agency).not.toHaveProperty('emoji');
  expect(agency.versions[0].snapshotJson).toEqual({ name: 'Custom 🚀' });
  expect(CreateAgencySchema.parse({ name: 'Custom 🚀', description: 'Owned', emoji: '🤖' })).not.toHaveProperty('emoji');
});

it('drops only emoji columns idempotently while preserving customized names, prompts and references', async () => {
  const db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [] });
  await db.initialize();
  try {
    await db.query('CREATE TABLE agent_entity (id text PRIMARY KEY, name text, systemPrompt text, emoji text)');
    await db.query('CREATE TABLE agency_entity (id text PRIMARY KEY, name text, emoji text)');
    await db.query('CREATE TABLE relation (agentId text REFERENCES agent_entity(id), agencyId text REFERENCES agency_entity(id))');
    await db.query('INSERT INTO agent_entity VALUES (?, ?, ?, ?)', ['agent', 'Custom 🚀', 'Keep my prompt 😊', '🤖']);
    await db.query('INSERT INTO agency_entity VALUES (?, ?, ?)', ['agency', 'Custom team 🚀', '🤖']);
    await db.query('INSERT INTO relation VALUES (?, ?)', ['agent', 'agency']);
    const migration = new EntityEmojiRemovalSeed(db);
    await migration.onModuleInit();
    await migration.onModuleInit();
    expect(await db.query('SELECT * FROM agent_entity')).toEqual([{ id: 'agent', name: 'Custom 🚀', systemPrompt: 'Keep my prompt 😊' }]);
    expect(await db.query('SELECT * FROM agency_entity')).toEqual([{ id: 'agency', name: 'Custom team 🚀' }]);
    expect(await db.query('SELECT * FROM relation')).toEqual([{ agentId: 'agent', agencyId: 'agency' }]);
  } finally {
    await db.destroy();
  }
});
