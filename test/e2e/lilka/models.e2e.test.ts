import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '@/server/lilka/models/domain/use-cases/delete-model.use-case';
import { QueryModelByIdUseCase } from '@/server/lilka/models/domain/use-cases/query-model-by-id.use-case';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { QueryModelsByProviderUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-provider.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let createModelUc: CreateModelUseCase;
let deleteModelUc: DeleteModelUseCase;
let queryModelByIdUc: QueryModelByIdUseCase;
let queryModelsUc: QueryModelsUseCase;
let queryModelsByProviderUc: QueryModelsByProviderUseCase;
let providerId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.models, e2eModules.providers]));
  createModelUc = app.get(CreateModelUseCase);
  deleteModelUc = app.get(DeleteModelUseCase);
  queryModelByIdUc = app.get(QueryModelByIdUseCase);
  queryModelsUc = app.get(QueryModelsUseCase);
  queryModelsByProviderUc = app.get(QueryModelsByProviderUseCase);
  const createProvider = app.get(CreateProviderUseCase);
  const provider = await createProvider.execute({
    name: 'Provider',
    baseUrl: 'https://test.com',
  });
  providerId = provider.id;
});

afterAll(async () => {
  await app.close();
});

describe('Models E2E', () => {
  it('creates and queries models', async () => {
    const model = await createModelUc.execute({ providerId, name: 'gpt-4' });
    expect(model.id).toBeDefined();

    const all = await queryModelsUc.execute();
    expect(all.length).toBeGreaterThanOrEqual(1);

    const byProvider = await queryModelsByProviderUc.execute(providerId);
    expect(byProvider.length).toBeGreaterThanOrEqual(1);

    await deleteModelUc.execute(model.id);
    const found = await queryModelByIdUc.execute(model.id);
    expect(found).toBeNull();
  });
});
