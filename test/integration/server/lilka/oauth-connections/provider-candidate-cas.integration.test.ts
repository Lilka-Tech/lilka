import { expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import { FreeSetupOrchestrator } from '@/server/lilka/free-setup/domain/services/free-setup-orchestrator.service';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import { ProvidersRepositoryAdapter } from '@/server/lilka/providers/outbound/adapters/providers.repository.adapter';

const logger = { debug() {}, info() {}, warn() {} } as any;
it('commits against the validated provider configuration and preserves a newer editor', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ProviderEntity], synchronize: true }).initialize();
  try {
    const repository = new ProvidersRepositoryAdapter(logger, db.getRepository(ProviderEntity));
    const original = await repository.create({ name: 'groq', baseUrl: 'https://original.example/v1', apiKey: 'original' });
    await repository.update(original.id, { baseUrl: 'https://new-editor.example/v1', apiKey: 'new-editor' });
    const seedModels = mock();
    const update = new UpdateProviderUseCase(logger, repository, { seedModels } as any, { execute: (id: string) => repository.findById(id) } as any);
    await expect(update.execute({ id: original.id, apiKey: 'stale-candidate' }, original)).rejects.toThrow('changed');
    expect((await repository.findById(original.id))?.apiKey).toBe('new-editor');
    expect(seedModels).not.toHaveBeenCalled();
  } finally {
    await db.destroy();
  }
});
it('rolls back an otherwise validated credential if model synchronization fails, including a missing previous key', async () => {
  for (const previous of ['previous-key', undefined]) {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ProviderEntity], synchronize: true }).initialize();
    try {
      const repository = new ProvidersRepositoryAdapter(logger, db.getRepository(ProviderEntity));
      const original = await repository.create({ name: 'groq', baseUrl: 'https://qa.example/v1', apiKey: previous });
      const update = new UpdateProviderUseCase(
        logger,
        repository,
        {
          seedModels: async () => {
            throw new Error('synthetic sync failure');
          },
        } as any,
        { execute: (id: string) => repository.findById(id) } as any,
      );
      const orchestrator = new FreeSetupOrchestrator(
        logger,
        repository,
        update,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        { testProviderConnection: async () => ({ ok: true, modelCount: 1 }) } as any,
      );
      await expect(orchestrator.applyApiKey('groq', 'candidate-key')).rejects.toThrow('preservada');
      expect((await repository.findById(original.id))?.apiKey ?? undefined).toBe(previous);
    } finally {
      await db.destroy();
    }
  }
});
