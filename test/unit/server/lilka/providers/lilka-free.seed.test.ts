import { describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { LILKA_FREE_MODEL_NAME, LilkaFreeSeed } from '@/server/lilka/providers/outbound/seed/lilka-free.seed';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

/** Minimal in-memory TypeORM repository double sufficient for the seed's access pattern. */
function fakeRepo<T extends { id?: string }>(): Repository<T> & { rows: T[] } {
  const rows: T[] = [];
  let counter = 0;
  const matches = (row: any, where: any): boolean => {
    if (!where) return true;
    return Object.entries(where).every(([key, value]) => {
      if (value && typeof value === 'object' && 'id' in (value as any)) return row[key]?.id === (value as any).id;
      return row[key] === value;
    });
  };
  const repo = {
    rows,
    create: (data: Partial<T>) => ({ ...data }) as T,
    save: async (entity: T) => {
      if (!entity.id) {
        entity.id = `id-${++counter}`;
        rows.push(entity);
      } else if (!rows.includes(entity)) {
        rows.push(entity);
      }
      return entity;
    },
    findOne: async ({ where }: any) => rows.find((row) => matches(row, where)) ?? null,
  } as unknown as Repository<T> & { rows: T[] };
  return repo;
}

describe('LilkaFreeSeed', () => {
  it('creates the umbrella provider and virtual model on first run', async () => {
    const providers = fakeRepo<ProviderEntity>();
    const models = fakeRepo<ModelEntity>();
    const seed = new LilkaFreeSeed(providers, models);

    const { provider, model } = await seed.seed();

    expect(provider.name).toBe(ProviderName.LILKA_FREE);
    expect(provider.billingMode).toBe(ProviderBillingMode.FREE);
    expect(provider.configurationRequired).toBe(false);
    expect(provider.baseUrl).toBe('');

    expect(model.name).toBe(LILKA_FREE_MODEL_NAME);
    expect(model.provider.id).toBe(provider.id);
    expect(model.pricePerMTokensIn).toBeNull();
    expect(model.pricePerMTokensOut).toBeNull();
  });

  it('is idempotent across repeated bootstraps', async () => {
    const providers = fakeRepo<ProviderEntity>();
    const models = fakeRepo<ModelEntity>();
    const seed = new LilkaFreeSeed(providers, models);

    await seed.seed();
    await seed.seed();
    await seed.seed();

    expect(providers.rows.filter((p) => p.name === ProviderName.LILKA_FREE)).toHaveLength(1);
    expect(models.rows.filter((m) => m.name === LILKA_FREE_MODEL_NAME)).toHaveLength(1);
  });

  it('converges a legacy provider row to the free facade', async () => {
    const providers = fakeRepo<ProviderEntity>();
    const models = fakeRepo<ModelEntity>();
    providers.rows.push({
      id: 'legacy',
      name: ProviderName.LILKA_FREE,
      baseUrl: '',
      billingMode: ProviderBillingMode.UNKNOWN,
      configurationRequired: true,
    } as ProviderEntity);
    const seed = new LilkaFreeSeed(providers, models);

    const { provider } = await seed.seed();

    expect(provider.id).toBe('legacy');
    expect(provider.billingMode).toBe(ProviderBillingMode.FREE);
    expect(provider.configurationRequired).toBe(false);
  });
});
