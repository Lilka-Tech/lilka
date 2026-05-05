import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '@/server/lilka/providers/domain/use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from '@/server/lilka/providers/domain/use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let createProvider: CreateProviderUseCase;
let queryProviders: QueryProvidersUseCase;
let queryProviderById: QueryProviderByIdUseCase;
let updateProvider: UpdateProviderUseCase;
let deleteProvider: DeleteProviderUseCase;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.providers, e2eModules.models]));
  createProvider = app.get(CreateProviderUseCase);
  queryProviders = app.get(QueryProvidersUseCase);
  queryProviderById = app.get(QueryProviderByIdUseCase);
  updateProvider = app.get(UpdateProviderUseCase);
  deleteProvider = app.get(DeleteProviderUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('Providers E2E', () => {
  let providerId: string;

  it('creates a provider', async () => {
    const provider = await createProvider.execute({
      name: 'custom-test-provider',
      baseUrl: 'https://api.custom.com/v1',
    });
    expect(provider.id).toBeDefined();
    providerId = provider.id;
  });

  it('queries providers', async () => {
    const all = await queryProviders.execute();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries by id', async () => {
    const found = await queryProviderById.execute(providerId);
    expect(found).not.toBeNull();
  });

  it('updates provider', async () => {
    const updated = await updateProvider.execute({ id: providerId, name: 'custom-test-provider-updated' });
    expect(updated!.name).toBe('custom-test-provider-updated');
  });

  it('deletes provider', async () => {
    await deleteProvider.execute(providerId);
    const found = await queryProviderById.execute(providerId);
    expect(found).toBeNull();
  });
});
