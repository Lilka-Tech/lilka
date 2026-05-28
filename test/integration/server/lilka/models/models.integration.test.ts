import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '@/server/lilka/models/domain/use-cases/delete-model.use-case';
import { QueryModelByIdUseCase } from '@/server/lilka/models/domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { QueryModelsByProviderUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case';
import { SyncProviderModelsUseCase } from '@/server/lilka/models/domain/use-cases/sync-provider-models.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let createModelUc: CreateModelUseCase;
let deleteModelUc: DeleteModelUseCase;
let queryModelByIdUc: QueryModelByIdUseCase;
let queryModelsUc: QueryModelsUseCase;
let queryModelsByProviderUc: QueryModelsByProviderUseCase;
let syncProviderModelsUc: SyncProviderModelsUseCase;
let createProvider: CreateProviderUseCase;
let providerId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.providers, modules.models]));
  createModelUc = app.get(CreateModelUseCase);
  deleteModelUc = app.get(DeleteModelUseCase);
  queryModelByIdUc = app.get(QueryModelByIdUseCase);
  queryModelsUc = app.get(QueryModelsUseCase);
  queryModelsByProviderUc = app.get(QueryModelsByProviderUseCase);
  syncProviderModelsUc = app.get(SyncProviderModelsUseCase);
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

  it('deletes a model', async () => {
    await deleteModelUc.execute(modelId);
    const found = await queryModelByIdUc.execute(modelId);
    expect(found).toBeNull();
  });
});
