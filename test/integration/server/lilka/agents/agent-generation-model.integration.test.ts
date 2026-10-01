import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { assertGenerationModelSelectable } from '@/server/lilka/agents/domain/generation-model.policy';
import { AgentResponseSchema, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentGenerationModelMigrationSeed } from '@/server/lilka/agents/outbound/seed/agent-generation-model-migration.seed';
import { PortableAgentConfigSchema } from '@/server/shared/portable/portable-resource.schemas';

const id = '00000000-0000-4000-8000-000000000001';
it('migrates optional generation model idempotently and clears it when its model is removed', async () => {
  const source = new DataSource({ type: 'sqlite', database: ':memory:' });
  await source.initialize();
  try {
    await source.query('PRAGMA foreign_keys = ON');
    await source.query('CREATE TABLE model_entity (id varchar PRIMARY KEY)');
    await source.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, name varchar)');
    await source.query("INSERT INTO agent_entity VALUES ('agent','Existing')");
    const migration = new AgentGenerationModelMigrationSeed(source);
    await migration.onModuleInit();
    expect((await source.query('SELECT generationModelId FROM agent_entity'))[0].generationModelId).toBeNull();
    await source.query('INSERT INTO model_entity VALUES (?)', [id]);
    await source.query('UPDATE agent_entity SET generationModelId = ?', [id]);
    await migration.onModuleInit();
    expect((await source.query('SELECT generationModelId FROM agent_entity'))[0].generationModelId).toBe(id);
    await source.query('DELETE FROM model_entity WHERE id = ?', [id]);
    expect((await source.query('SELECT generationModelId FROM agent_entity'))[0].generationModelId).toBeNull();
  } finally {
    await source.destroy();
  }
});
it('shares nullable optional generator configuration across API and portable documents', () => {
  expect(UpdateAgentSchema.parse({ id, generationModelId: id }).generationModelId).toBe(id);
  expect(UpdateAgentSchema.parse({ id, generationModelId: null }).generationModelId).toBeNull();
  expect(AgentResponseSchema.shape.generationModelId.parse(id)).toBe(id);
  expect(PortableAgentConfigSchema.shape.generationModelRef.parse('model:generator')).toBe('model:generator');
});
it('requires a generative model only when the optional generator is configured', async () => {
  await assertGenerationModelSelectable(null);
  const source = (model: unknown) => ({ getRepository: () => ({ findOneBy: async () => model }) }) as unknown as DataSource;
  await assertGenerationModelSelectable(id, source({ id, interactionKind: 'generative' }));
  await expect(assertGenerationModelSelectable(id, source({ id, interactionKind: 'choice' }))).rejects.toThrow('System 2');
  await expect(assertGenerationModelSelectable(id, source(null))).rejects.toThrow('not found');
});
