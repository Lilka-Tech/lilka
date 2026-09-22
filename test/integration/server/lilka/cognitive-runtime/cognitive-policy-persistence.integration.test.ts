import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { CreateAgentSchema, toAgentResponse, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { CognitivePolicyMigrationSeed } from '@/server/lilka/cognitive-runtime/outbound/seed/cognitive-policy-migration.seed';
import { createTestApp, modules } from '../setup';

const policy = CognitivePolicySchema.parse({
  version: 1,
  controller: 'generative',
  routes: {
    loop: { engines: [{ kind: 'model', id: '10000000-0000-4000-8000-000000000001' }] },
    coding: { engines: [{ kind: 'model', id: '10000000-0000-4000-8000-000000000002' }], fallbackOn: [] },
  },
  memory: { retrieval: false, scopes: [], writeMode: 'disabled' },
});

it('COMP-02 backfills composition without rewriting old settings and preserves edited policies on repeat migration', async () => {
  const source = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await source.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, executionStrategy varchar, decisionMode varchar)');
    await source.query("INSERT INTO agent_entity VALUES ('legacy', 'system_1_first', 'authority')");
    const migration = new CognitivePolicyMigrationSeed(source);
    await migration.onModuleInit();
    expect(await source.query('SELECT * FROM agent_entity')).toEqual([
      { id: 'legacy', executionStrategy: 'system_1_first', decisionMode: 'authority', cognitivePolicy: null },
    ]);
    await source.query('UPDATE agent_entity SET cognitivePolicy = ?', [JSON.stringify(policy)]);
    await migration.onModuleInit();
    const rows = await source.query('SELECT cognitivePolicy FROM agent_entity');
    expect(JSON.parse(rows[0].cognitivePolicy)).toEqual(policy);
    expect((await source.query('PRAGMA table_info(agent_entity)')).filter((column: { name: string }) => column.name === 'cognitivePolicy')).toHaveLength(1);
  } finally {
    await source.destroy();
  }
});

describe('CRU-08 real Agent persistence', () => {
  let app: Awaited<ReturnType<typeof createTestApp>>['app'];
  beforeAll(async () => {
    ({ app } = await createTestApp([modules.agents, modules.providers, modules.models, modules.tools]));
  });
  afterAll(async () => {
    await app?.close();
  });

  it('AD-021 preserves explicit policy through create, update and API reload', async () => {
    const created = await app.get(CreateAgentUseCase).execute(
      CreateAgentSchema.parse({
        name: 'Cognitive persistence',
        executionStrategy: 'system_2_only',
        cognitivePolicy: policy,
        runtimeProfile: 'custom',
        runtimeBehaviorOverrides: { 'tool-routing': { enabled: false } },
      }),
    );
    const query = app.get(QueryAgentByIdUseCase);
    const reload = await query.execute(created.id);
    expect(reload.cognitivePolicy).toEqual(policy);
    expect(toAgentResponse(reload).cognitivePolicy).toEqual(policy);
    expect(toAgentResponse(reload).runtimeProfile).toBe('custom');
    expect(toAgentResponse(reload).runtimeBehaviorOverrides).toEqual({ 'tool-routing': { enabled: false } });
    await app.get(UpdateAgentUseCase).execute(created.id, UpdateAgentSchema.parse({ id: created.id, description: 'Renamed context' }));
    expect((await query.execute(created.id)).cognitivePolicy).toEqual(policy);
    await app.get(UpdateAgentUseCase).execute(created.id, UpdateAgentSchema.parse({ id: created.id, cognitivePolicy: policy }));
    const afterAttemptedSave = await query.execute(created.id);
    expect(afterAttemptedSave.cognitivePolicy).toEqual(policy);
    expect(afterAttemptedSave.executionStrategy).toBe('system_2_only');
  });

  it('rejects invalid policy payloads and leaves missing policy absent in partial patches', () => {
    expect(CreateAgentSchema.safeParse({ name: 'Invalid policy', cognitivePolicy: { ...policy, version: 2 } }).success).toBe(false);
    expect(
      UpdateAgentSchema.safeParse({
        id: '10000000-0000-4000-8000-000000000009',
        cognitivePolicy: { ...policy, routes: { loop: { engines: [{ kind: 'model', id: 'no-model' }] } } },
      }).success,
    ).toBe(false);
    expect('cognitivePolicy' in UpdateAgentSchema.parse({ id: '10000000-0000-4000-8000-000000000009', name: 'Unrelated edit' })).toBe(false);
  });
});

it('COMP-02 migration preserves provider references, observational authority and existing unrelated data', async () => {
  const source = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await source.query(
      'CREATE TABLE agent_entity (id varchar PRIMARY KEY, name varchar, systemPrompt text, executionStrategy varchar, decisionMode varchar, decisionModelId varchar, modelId varchar, cognitivePolicy text, executionSequence text, fallbackModelIds text, acpCommand varchar, acpArgs text, acpEnv text, acpProviderId varchar)',
    );
    await source.query(
      'CREATE TABLE acp_provider_entity (id varchar PRIMARY KEY, name varchar, command varchar, args text, envData text, createdAt datetime, updatedAt datetime)',
    );
    const decisionId = '10000000-0000-4000-8000-000000000051';
    const modelId = '10000000-0000-4000-8000-000000000052';
    const agentId = '10000000-0000-4000-8000-000000000053';
    await source.query('INSERT INTO agent_entity(id,name,systemPrompt,executionStrategy,decisionMode,decisionModelId,modelId) VALUES (?,?,?,?,?,?,?)', [
      agentId,
      'Keep name',
      'Keep instructions',
      'system_2_first',
      'shadow',
      decisionId,
      modelId,
    ]);
    const acpAgentId = '10000000-0000-4000-8000-000000000054';
    await source.query('INSERT INTO agent_entity(id,name,acpCommand,acpArgs,acpEnv) VALUES (?,?,?,?,?)', [
      acpAgentId,
      'Existing local ACP',
      'local-agent',
      JSON.stringify(['--acp']),
      JSON.stringify({ TEST_CONFIG: 'preserved' }),
    ]);
    const migration = new CognitivePolicyMigrationSeed(source);
    await migration.onModuleInit();
    await migration.onModuleInit();
    const [row] = await source.query('SELECT * FROM agent_entity WHERE id = ?', [agentId]);
    expect(row.name).toBe('Keep name');
    expect(row.systemPrompt).toBe('Keep instructions');
    expect(row.modelId).toBe(modelId);
    expect(JSON.parse(row.cognitivePolicy)).toMatchObject({
      controller: 'generative',
      decisionParticipation: 'shadow',
      routes: { loop: { engines: [{ kind: 'model', id: modelId }] }, tool_selection: { engines: [{ kind: 'decision', id: decisionId }] } },
    });
    const [acp] = await source.query('SELECT * FROM acp_provider_entity');
    expect(acp).toMatchObject({ id: acpAgentId, command: 'local-agent', args: '--acp', envData: JSON.stringify({ TEST_CONFIG: 'preserved' }) });
    const [acpRow] = await source.query('SELECT cognitivePolicy, acpCommand FROM agent_entity WHERE id = ?', [acpAgentId]);
    expect(JSON.parse(acpRow.cognitivePolicy).routes.loop.engines).toEqual([{ kind: 'acp', id: acpAgentId }]);
    expect(acpRow.acpCommand).toBe('local-agent');
  } finally {
    await source.destroy();
  }
});
