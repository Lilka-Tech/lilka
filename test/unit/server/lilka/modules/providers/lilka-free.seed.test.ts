import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { LilkaFreeSeed } from '@/server/lilka/providers/outbound/seed/lilka-free.seed';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { LILKA_FREE_MODEL_NAME } from '@/server/shared/helpers/lilka-free-model';

describe('LilkaFreeSeed', () => {
  let ds: DataSource | null = null;

  afterEach(async () => {
    if (ds?.isInitialized) await ds.destroy();
    ds = null;
  });

  it('deduplicates multiple custom-models providers and Lilka Free rows cleanly while preserving custom models', async () => {
    ds = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [ProviderEntity, ModelEntity],
      synchronize: true,
    });
    await ds.initialize();

    const providers = ds.getRepository(ProviderEntity);
    const models = ds.getRepository(ModelEntity);

    const p1 = await providers.save(
      providers.create({ name: 'custom-models', baseUrl: '', billingMode: ProviderBillingMode.UNKNOWN, configurationRequired: false }),
    );
    const p2 = await providers.save(
      providers.create({ name: 'custom-models', baseUrl: '', billingMode: ProviderBillingMode.UNKNOWN, configurationRequired: false }),
    );
    const p3 = await providers.save(
      providers.create({ name: 'lilka-free', baseUrl: '', billingMode: ProviderBillingMode.UNKNOWN, configurationRequired: false }),
    );

    await models.save(models.create({ provider: p1, name: LILKA_FREE_MODEL_NAME, supportsTools: true, supportsStreaming: true }));
    const configuredFree = await models.save(
      models.create({
        provider: p2,
        name: LILKA_FREE_MODEL_NAME,
        supportsTools: true,
        supportsStreaming: true,
        executionSequence: [{ type: 'model', id: '00000000-0000-4000-8000-000000000001' }],
      }),
    );
    await models.save(models.create({ provider: p3, name: LILKA_FREE_MODEL_NAME, supportsTools: true, supportsStreaming: true }));
    await models.save(models.create({ provider: p3, name: 'My Custom Router', supportsTools: true, supportsStreaming: true }));

    const seed = new LilkaFreeSeed(ds);
    const result = await seed.seed();

    const remainingProviders = await providers.find();
    const remainingModels = await models.find({ relations: { provider: true } });

    expect(remainingProviders).toHaveLength(1);
    expect(remainingProviders[0]?.name).toBe('custom-models');
    expect(result.model.id).toBe(configuredFree.id);
    expect(remainingModels.filter((m) => m.name === LILKA_FREE_MODEL_NAME)).toHaveLength(1);
    expect(remainingModels.find((m) => m.name === 'My Custom Router')?.provider.id).toBe(remainingProviders[0]?.id);
  });
});
