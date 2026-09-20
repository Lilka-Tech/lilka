import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { CurationStageSchemaMigrationSeed } from '@/server/lilka/memories/outbound/seed/curation-stage-schema-migration.seed';
import { curationStageTools } from '@/server/lilka/steps/domain/curation-stage';
import { CreateStepSchema, StepResponseSchema, toStepResponse, UpdateStepSchema } from '@/server/lilka/steps/inbound/dtos/steps.dto';

it('round-trips explicit stages through the API contract and rejects arbitrary capabilities', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  expect(CreateStepSchema.parse({ agencyId: id, name: 'Custom', curationStage: 'classify' }).curationStage).toBe('classify');
  expect(UpdateStepSchema.parse({ id, curationStage: null }).curationStage).toBeNull();
  expect(() => UpdateStepSchema.parse({ id, curationStage: 'all-tools' })).toThrow();
  expect(StepResponseSchema.parse(toStepResponse({ id, agencyId: id, name: 'Custom', curationStage: 'investigative' } as any)).curationStage).toBe(
    'investigative',
  );
});

it('adds stage capabilities without assigning roles to existing custom steps', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE step_entity (id text PRIMARY KEY, name text)');
    await db.query("INSERT INTO step_entity VALUES ('custom', 'Classificar evidência selecionada')");
    const migration = new CurationStageSchemaMigrationSeed(db);
    await migration.runPostListenBootstrap();
    await migration.runPostListenBootstrap();
    expect(await db.query('SELECT * FROM step_entity')).toEqual([{ id: 'custom', name: 'Classificar evidência selecionada', curationStage: null }]);
    await db.query("UPDATE step_entity SET curationStage = 'investigative'");
    await migration.runPostListenBootstrap();
    expect((await db.query('SELECT curationStage FROM step_entity'))[0].curationStage).toBe('investigative');
  } finally {
    await db.destroy();
  }
});

it('separates read-only classification, each provider, publication and summary', () => {
  const classify = curationStageTools('classify');
  expect(classify.has('read_curation_sources')).toBe(true);
  expect(classify.has('read_operational_memory')).toBe(true);
  expect(classify.has('read_investigative_memory')).toBe(true);
  expect([...classify].some((name) => name.startsWith('write_'))).toBe(false);
  expect(curationStageTools('operational').has('write_operational_memory')).toBe(true);
  expect(curationStageTools('operational').has('write_investigative_memory')).toBe(false);
  expect(curationStageTools('investigative').has('write_investigative_memory')).toBe(true);
  expect(curationStageTools('investigative').has('write_operational_memory')).toBe(false);
  expect(curationStageTools('chronicle').has('publish_chronicle')).toBe(true);
  expect([...curationStageTools('summary')]).toEqual(['read_trigger_source', 'send_task']);
});
