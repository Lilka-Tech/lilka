import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '@/server/lilka/models/domain/use-cases/delete-model.use-case';
import { EstimateCostUseCase } from '@/server/lilka/models/domain/use-cases/estimate-cost.use-case';
import { QueryModelByIdUseCase } from '@/server/lilka/models/domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { QueryModelsByProviderUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case';
import { SyncProviderModelsUseCase } from '@/server/lilka/models/domain/use-cases/sync-provider-models.use-case';
import { UpdateModelUseCase } from '@/server/lilka/models/domain/use-cases/update-model.use-case';
import { CreateModelSchema, UpdateModelSchema } from '@/server/lilka/models/inbound/dtos/model.dto';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ModelPreferenceEntity } from '@/server/lilka/user-settings/domain/entities/model-preference.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let createModelUc: CreateModelUseCase;
let deleteModelUc: DeleteModelUseCase;
let queryModelByIdUc: QueryModelByIdUseCase;
let queryModelsUc: QueryModelsUseCase;
let queryModelsByProviderUc: QueryModelsByProviderUseCase;
let syncProviderModelsUc: SyncProviderModelsUseCase;
let estimateCostUc: EstimateCostUseCase;
let createProvider: CreateProviderUseCase;
let providerId: any;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.providers, modules.models]));
  createModelUc = app.get(CreateModelUseCase);
  deleteModelUc = app.get(DeleteModelUseCase);
  queryModelByIdUc = app.get(QueryModelByIdUseCase);
  queryModelsUc = app.get(QueryModelsUseCase);
  queryModelsByProviderUc = app.get(QueryModelsByProviderUseCase);
  syncProviderModelsUc = app.get(SyncProviderModelsUseCase);
  estimateCostUc = app.get(EstimateCostUseCase);
  createProvider = app.get(CreateProviderUseCase);

  const provider = await createProvider.execute({
    name: ProviderName.OPENAI,
    baseUrl: 'https://api.test.com',
  });
  providerId = provider.id;
});

afterAll(async () => {
  await app.close();
});

describe('Models module integration', () => {
  it('registers one selectable Jev choice model without erasing existing metadata', async () => {
    const provider = await createProvider.execute({ name: ProviderName.TYPESAFE, baseUrl: 'https://api.typesafe.ai' });
    const seed = app.get(ModelsSeed) as ModelsSeed;
    const config = { name: ProviderName.TYPESAFE, baseUrl: 'https://api.typesafe.ai' };
    const old = await createModelUc.execute({ providerId: provider.id, name: 'jev-latest', pricePerMTokensIn: 2 });
    expect((await seed.seedModels(provider.id, config))[1]).toBeNull();
    expect((await seed.seedModels(provider.id, config))[1]).toBeNull();
    const models = await queryModelsByProviderUc.execute(provider.id);
    expect(models).toHaveLength(1);
    expect(models[0]?.id).toBe(old.id);
    expect(models[0]?.interactionKind).toBe('choice');
    expect(models[0]?.supportsTools).toBe(false);
    expect(models[0]?.supportsStreaming).toBe(false);
    expect(models[0]?.pricePerMTokensIn).toBe(2);
  });
  it('defaults existing models to generative and round trips choice through model DTOs', async () => {
    const ordinary = await createModelUc.execute({ providerId, name: 'interaction-generative' });
    const choice = await createModelUc.execute({ providerId, name: 'interaction-choice', interactionKind: 'choice' });
    expect((await queryModelByIdUc.execute(ordinary.id))?.interactionKind).toBe('generative');
    expect((await queryModelByIdUc.execute(choice.id))?.interactionKind).toBe('choice');
    expect(CreateModelSchema.safeParse({ providerId, name: 'invalid-kind', interactionKind: 'score' }).success).toBe(false);
    expect(UpdateModelSchema.safeParse({ id: choice.id, interactionKind: 'score' }).success).toBe(false);
  });
  it('rejects blank names and provider-local collisions without changing identity, references or prices', async () => {
    const update = app.get(UpdateModelUseCase) as UpdateModelUseCase;
    const source = app.get(DataSource) as DataSource;
    const provider = await createProvider.execute({ name: 'Model lifecycle190', baseUrl: 'http://127.0.0.1:9/v1' });
    const other = await createProvider.execute({ name: 'Other model lifecycle190', baseUrl: 'http://127.0.0.1:9/v1' });
    expect(CreateModelSchema.safeParse({ providerId: provider.id, name: '  ' }).success).toBe(false);
    await expect(createModelUc.execute({ providerId: provider.id, name: '  ' })).rejects.toThrow('vazio');
    const first = await createModelUc.execute({ providerId: provider.id, name: '  primary190  ', pricePerMTokensIn: 4 });
    const taken = await createModelUc.execute({ providerId: provider.id, name: 'taken190' });
    const foreign = await createModelUc.execute({ providerId: other.id, name: 'taken190' });
    const agent = await source
      .getRepository(AgentEntity)
      .save({ name: 'Model rename reference190', description: 'Owned fixture', executionSequence: [{ type: 'model', id: first.id }] });
    expect(first.name).toBe('primary190');
    expect(UpdateModelSchema.safeParse({ id: first.id, name: '  ' }).success).toBe(false);
    await expect(update.execute(first.id, { name: '  ' })).rejects.toThrow('vazio');
    await expect(update.execute(first.id, { name: 'taken190', pricePerMTokensIn: 9 })).rejects.toThrow('Já existe');
    expect((await queryModelByIdUc.execute(first.id))?.pricePerMTokensIn).toBe(4);
    expect((await queryModelByIdUc.execute(first.id))?.name).toBe('primary190');
    expect((await update.execute(first.id, { name: '  renamed190  ' }))?.name).toBe('renamed190');
    expect((await source.getRepository(AgentEntity).findOneBy({ id: agent.id }))?.executionSequence).toEqual([{ type: 'model', id: first.id }]);
    await expect(deleteModelUc.execute(first.id)).rejects.toThrow('referenciado');
    const results = await Promise.allSettled([1, 2].map(() => createModelUc.execute({ providerId: provider.id, name: 'concurrent190' })));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await queryModelsByProviderUc.execute(provider.id)).filter((model) => model.name === 'concurrent190')).toHaveLength(1);
    expect((await queryModelByIdUc.execute(foreign.id))?.name).toBe('taken190');
    expect((await queryModelByIdUc.execute(taken.id))?.name).toBe('taken190');
    await source.getRepository(AgentEntity).delete(agent.id);
  });

  it('preserves direct, JSON, preference, history and portable model references during catalog pruning', async () => {
    const source = app.get(DataSource) as DataSource;
    const provider = await createProvider.execute({ name: 'Reference preservation', baseUrl: 'http://127.0.0.1:1235/v1' });
    const models = await Promise.all(
      ['direct', 'sequence', 'fallback', 'preference', 'history', 'mapping', 'unused'].map((name) => createModelUc.execute({ providerId: provider.id, name })),
    );
    const [direct, sequence, fallback, preference, history, mapping, unused] = models;
    const agents = source.getRepository(AgentEntity);
    const agent = await agents.save(
      agents.create({
        name: 'Reference fixture',
        description: 'Owned test',
        model: direct,
        executionSequence: [{ type: 'model', id: sequence!.id }],
        fallbackModelIds: [fallback!.id],
      }),
    );
    const settings = await source.getRepository(UserSettingsEntity).save({});
    await source.getRepository(ModelPreferenceEntity).save({ purpose: 'reference-fixture', userSettings: settings, model: preference });
    await source
      .getRepository(ExecutionModelCallEntity)
      .save({ executionId: crypto.randomUUID(), idempotencyKey: 'fixture', modelId: history!.id, preparedAt: new Date(), status: 'completed' });
    await source
      .getRepository(ProjectSyncMappingEntity)
      .save({ projectId: crypto.randomUUID(), entityType: 'model', harnessRef: 'model:main', localId: mapping!.id });
    expect(await syncProviderModelsUc.execute(provider.id, [])).toEqual({ created: 0, removed: 1, deduplicated: 0 });
    for (const model of models.slice(0, -1)) expect((await queryModelByIdUc.execute(model!.id))?.id).toBe(model!.id);
    expect(await queryModelByIdUc.execute(unused!.id)).toBeNull();
    const retained = await agents.findOneOrFail({ where: { id: agent.id }, relations: ['model'] });
    expect(retained.model?.id).toBe(direct!.id);
    expect(retained.executionSequence).toEqual([{ type: 'model', id: sequence!.id }]);
    for (const model of [direct, sequence, fallback, preference, mapping]) await expect(deleteModelUc.execute(model!.id)).rejects.toThrow(/referenciado/);
    expect(
      await syncProviderModelsUc.execute(
        provider.id,
        models.slice(0, -1).map((model) => model!.name),
      ),
    ).toEqual({ created: 0, removed: 0, deduplicated: 0 });
    await deleteModelUc.execute(history!.id);
    expect(await queryModelByIdUc.execute(history!.id)).toBeNull();
    expect((await source.getRepository(ExecutionModelCallEntity).findOneByOrFail({ modelId: history!.id })).modelId).toBe(history!.id);
    const active = await createModelUc.execute({ providerId: provider.id, name: 'active' });
    const call = await source
      .getRepository(ExecutionModelCallEntity)
      .save({ executionId: crypto.randomUUID(), idempotencyKey: 'active', modelId: active.id, preparedAt: new Date(), status: 'streaming' });
    await expect(deleteModelUc.execute(active.id)).rejects.toThrow(/referenciado/);
    await source.getRepository(ExecutionModelCallEntity).update(call.id, { status: 'completed' });
    await deleteModelUc.execute(active.id);
    expect(await queryModelByIdUc.execute(active.id)).toBeNull();
  });

  it('does not deduplicate away an identity used by an agent', async () => {
    const source = app.get(DataSource) as DataSource;
    const provider = await createProvider.execute({ name: 'Duplicate preservation', baseUrl: 'http://127.0.0.1:1235/v1' });
    const first = await createModelUc.execute({ providerId: provider.id, name: 'same' });
    // Simulate legacy duplicates written before the manual-create collision guard.
    const referenced = await source.getRepository(ModelEntity).save({ provider: { id: provider.id }, name: 'same' });
    await source.getRepository(ModelEntity).save({ provider: { id: provider.id }, name: 'same' });
    await source
      .getRepository(AgentEntity)
      .save({ name: 'Duplicate fixture', description: 'Owned test', executionSequence: [{ type: 'model', id: referenced.id }] });
    expect(await syncProviderModelsUc.execute(provider.id, ['same'])).toEqual({ created: 0, removed: 0, deduplicated: 1 });
    expect((await queryModelByIdUc.execute(first.id))?.id).toBe(first.id);
    expect((await queryModelByIdUc.execute(referenced.id))?.id).toBe(referenced.id);
  });

  let modelId: string;

  it('creates a model', async () => {
    const model = await createModelUc.execute({
      providerId,
      name: 'gpt-4',
      supportsTools: true,
      supportsStreaming: true,
    });
    expect(model.id).toBeDefined();
    expect(model.name).toBe('gpt-4');
    modelId = model.id;
  });

  it('queries all models with provider relation', async () => {
    const all = await queryModelsUc.execute();
    expect(all.length).toBeGreaterThanOrEqual(1);
    expect(all[0].provider).toBeDefined();
  });

  it('queries models by provider', async () => {
    const models = await queryModelsByProviderUc.execute(providerId);
    expect(models.length).toBeGreaterThanOrEqual(1);
  });

  it('queries model by id', async () => {
    const found = await queryModelByIdUc.execute(modelId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('gpt-4');
  });

  it('syncs provider models', async () => {
    const result = await syncProviderModelsUc.execute(providerId, ['gpt-4', 'gpt-3.5-turbo']);
    expect(result.created).toBeGreaterThanOrEqual(0);
  });

  it('estimates cost for a model', async () => {
    // We already have a model created in the previous step
    // update the model to have prices
    const updateModelUc = app.get(require('@/server/lilka/models/domain/use-cases/update-model.use-case').UpdateModelUseCase);
    await updateModelUc.execute(modelId, {
      pricePerMTokensIn: 10,
      pricePerMTokensOut: 20,
    });

    const cost = await estimateCostUc.execute(modelId, 100000, 50000);
    // (100000 / 1000000) * 10 = 1
    // (50000 / 1000000) * 20 = 1
    // 1 + 1 = 2
    expect(cost).toEqual({ status: 'calculated', amountUsd: 2 });
  });

  it('deletes a model', async () => {
    await deleteModelUc.execute(modelId);
    const found = await queryModelByIdUc.execute(modelId);
    expect(found).toBeNull();
  });
});
