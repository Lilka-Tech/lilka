import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '@/server/lilka/providers/domain/use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from '@/server/lilka/providers/domain/use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import { createTestApp, modules } from '../setup';

let app: any;
let createProvider: CreateProviderUseCase;
let queryProviders: QueryProvidersUseCase;
let queryProviderById: QueryProviderByIdUseCase;
let updateProvider: UpdateProviderUseCase;
let deleteProvider: DeleteProviderUseCase;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.providers, modules.models]));
  createProvider = app.get(CreateProviderUseCase);
  queryProviders = app.get(QueryProvidersUseCase);
  queryProviderById = app.get(QueryProviderByIdUseCase);
  updateProvider = app.get(UpdateProviderUseCase);
  deleteProvider = app.get(DeleteProviderUseCase);
});

afterAll(async () => {
  await app.close();
});

describe('ProviderService integration', () => {
  let providerId: string;

  it('creates a provider', async () => {
    const provider = await createProvider.execute({
      name: 'custom-test-provider',
      baseUrl: 'https://api.custom.com/v1',
    });
    expect(provider.id).toBeDefined();
    expect(provider.name).toBe('custom-test-provider');
    providerId = provider.id;
  });

  it('queries all providers', async () => {
    const all = await queryProviders.execute();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries provider by id', async () => {
    const found = await queryProviderById.execute(providerId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('custom-test-provider');
  });

  it('updates a provider', async () => {
    const updated = await updateProvider.execute({ id: providerId, name: 'custom-test-provider-updated' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('custom-test-provider-updated');
  });

  it('returns null when updating non-existent provider', async () => {
    const result = await updateProvider.execute({
      id: '00000000-0000-0000-0000-000000000000',
      name: 'non-existent-provider',
    });
    expect(result).toBeNull();
  });

  it('deletes a provider', async () => {
    await deleteProvider.execute(providerId);
    const found = await queryProviderById.execute(providerId);
    expect(found).toBeNull();
  });
});
