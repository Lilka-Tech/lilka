import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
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
  it('normalizes custom names and preserves reserved integration identities', async () => {
    await expect(createProvider.execute({ name: '   ', baseUrl: 'http://127.0.0.1:9/v1' })).rejects.toThrow('vazio');
    const custom = await createProvider.execute({ name: '  normalized-provider189  ', baseUrl: 'http://127.0.0.1:9/v1' });
    expect(custom.name).toBe('normalized-provider189');
    await expect(updateProvider.execute({ id: custom.id, name: '   ' })).rejects.toThrow('vazio');
    await expect(updateProvider.execute({ id: custom.id, name: 'openai' })).rejects.toThrow('provider de sistema');
    expect((await queryProviderById.execute(custom.id))?.name).toBe(custom.name);
    expect((await updateProvider.execute({ id: custom.id, name: '  renamed-provider189  ' }))?.name).toBe('renamed-provider189');
    await deleteProvider.execute(custom.id);
  });

  it('preserves JSON-only fallback/sequence references and provider Harness mappings', async () => {
    const db = app.get(DataSource) as DataSource;
    const provider = await createProvider.execute({ name: 'guard-json-provider', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'SYNTHETIC_PRESERVED' });
    const model = await db.getRepository(ModelEntity).save({ name: 'guard-json-model', provider: { id: provider.id } });
    const agent = await db.getRepository(AgentEntity).save({
      name: 'JSON-only guard agent',
      description: 'Fixture',
      modelId: null,
      executionSequence: [{ type: 'model', id: model.id }],
      fallbackModelIds: [model.id],
    });
    await expect(deleteProvider.execute(provider.id)).rejects.toThrow(model.id);
    expect((await queryProviderById.execute(provider.id))?.apiKey).toBe('SYNTHETIC_PRESERVED');
    expect((await db.getRepository(AgentEntity).findOneByOrFail({ id: agent.id })).executionSequence).toEqual([{ type: 'model', id: model.id }]);
    await db.getRepository(AgentEntity).delete(agent.id);
    const mapping = await db
      .getRepository(ProjectSyncMappingEntity)
      .save({ projectId: crypto.randomUUID(), entityType: 'provider', harnessRef: 'provider:guard-json', localId: provider.id });
    await expect(deleteProvider.execute(provider.id)).rejects.toThrow(mapping.projectId);
    expect(await db.getRepository(ModelEntity).findOneBy({ id: model.id })).not.toBeNull();
    await db.getRepository(ProjectSyncMappingEntity).delete(mapping.id);
    await deleteProvider.execute(provider.id);
    expect(await db.getRepository(ModelEntity).findOneBy({ id: model.id })).toBeNull();
  });

  it('rolls back model cascade and credentials when provider deletion fails', async () => {
    const db = app.get(DataSource) as DataSource;
    const provider = await createProvider.execute({ name: 'guard-rollback-provider', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'SYNTHETIC_ROLLBACK' });
    const model = await db.getRepository(ModelEntity).save({ name: 'guard-rollback-model', provider: { id: provider.id } });
    await db.query("CREATE TRIGGER reject_provider_delete BEFORE DELETE ON provider_entity BEGIN SELECT RAISE(ABORT, 'injected provider delete failure'); END");
    try {
      await expect(deleteProvider.execute(provider.id)).rejects.toThrow('injected provider delete failure');
      expect((await queryProviderById.execute(provider.id))?.apiKey).toBe('SYNTHETIC_ROLLBACK');
      expect(await db.getRepository(ModelEntity).findOneBy({ id: model.id })).not.toBeNull();
    } finally {
      await db.query('DROP TRIGGER reject_provider_delete');
    }
    await deleteProvider.execute(provider.id);
  });

  let providerId: any;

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
