import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepositoryAdapter } from '@/server/lilka/models/outbound/adapters/models.repository.adapter';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';

it('commits concurrent provider syncs and remains writable after reopening SQLite', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-model-sync-'));
  const options = { type: 'sqlite' as const, database: join(root, 'state.db'), entities: [ModelEntity, ProviderEntity], synchronize: true };
  let db = await new DataSource(options).initialize();
  const logger = { info() {} } as never;
  const adapter = () => new ModelsRepositoryAdapter(db.getRepository(ModelEntity), db.getRepository(ProviderEntity), logger);
  try {
    const providers = await db
      .getRepository(ProviderEntity)
      .save(Array.from({ length: 8 }, (_, i) => ({ name: `QA ${i}`, baseUrl: 'http://example.invalid' })));
    const repository = adapter();
    const results = await Promise.allSettled(
      providers.map((provider) =>
        repository.runInTransaction(async (tx) => {
          await tx.findByProvider(provider.id);
          await new Promise((resolve) => setTimeout(resolve, 5));
          await tx.createAndSave({ providerId: provider.id, name: `model-${provider.id}` });
        }),
      ),
    );
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    expect(db.createQueryRunner().isTransactionActive).toBe(false);
    await db.destroy();
    db = await new DataSource({ ...options, synchronize: false }).initialize();
    expect(await db.getRepository(ModelEntity).count()).toBe(8);
    await adapter().runInTransaction((tx) => tx.createAndSave({ providerId: providers[0].id, name: 'after-restart' }));
    expect(db.createQueryRunner().isTransactionActive).toBe(false);
    await db.destroy();
    db = await new DataSource({ ...options, synchronize: false }).initialize();
    expect(await db.getRepository(ModelEntity).count()).toBe(9);
  } finally {
    if (db.isInitialized) await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
