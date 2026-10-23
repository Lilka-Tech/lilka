import { describe, expect, it } from 'bun:test';
import type { DataSource, EntityManager } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { LILKA_FREE_MODEL_NAME, LilkaFreeSeed } from '@/server/lilka/providers/outbound/seed/lilka-free.seed';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

/** In-memory repository double keyed by entity target, sufficient for the seed's access pattern. */
function makeManager() {
  const store = new Map<unknown, any[]>();
  store.set(ProviderEntity, []);
  store.set(ModelEntity, []);
  let counter = 0;

  const matches = (row: any, where: any): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === 'object' && 'id' in (value as any)) return row[key]?.id === (value as any).id;
      return row[key] === value;
    });

  const getRepository = (target: unknown) => {
    const rows = store.get(target) ?? [];
    if (!store.has(target)) store.set(target, rows);
    return {
      create: (data: any) => ({ ...data }),
      save: async (entity: any) => {
        if (!entity.id) {
          entity.id = `id-${++counter}`;
          rows.push(entity);
        } else if (!rows.includes(entity)) {
          const index = rows.findIndex((row) => row.id === entity.id);
          if (index >= 0) rows[index] = entity;
          else rows.push(entity);
        }
        return entity;
      },
      findOne: async ({ where }: any) => rows.find((row) => matches(row, where)) ?? null,
      find: async ({ where }: any) => rows.filter((row) => matches(row, where)),
      delete: async (id: string) => {
        const index = rows.findIndex((row) => row.id === id);
        if (index >= 0) rows.splice(index, 1);
      },
    };
  };

  const manager = { getRepository } as unknown as EntityManager;
  return { manager, store };
}

function makeSeed() {
  const { manager, store } = makeManager();
  const dataSource = {
    transaction: async (fn: (m: EntityManager) => Promise<unknown>) => fn(manager),
  } as unknown as DataSource;
  const seed = new LilkaFreeSeed(dataSource);
  return { seed, store };
}

describe('LilkaFreeSeed', () => {
  it('creates the built-in custom model on first run', async () => {
    const { seed } = makeSeed();

    const { provider, model } = await seed.seed();

    expect(provider.name).toBe('custom-models');
    expect(provider.billingMode).toBe(ProviderBillingMode.UNKNOWN);
    expect(provider.configurationRequired).toBe(false);
    expect(provider.baseUrl).toBe('');

    expect(model.name).toBe(LILKA_FREE_MODEL_NAME);
    expect(model.provider.id).toBe(provider.id);
    expect(model.pricePerMTokensIn).toBeNull();
    expect(model.pricePerMTokensOut).toBeNull();
  });

  it('is idempotent across repeated bootstraps', async () => {
    const { seed, store } = makeSeed();

    await seed.seed();
    await seed.seed();
    await seed.seed();

    expect((store.get(ProviderEntity) ?? []).filter((p) => p.name === 'custom-models')).toHaveLength(1);
    expect((store.get(ModelEntity) ?? []).filter((m: ModelEntity) => m.name === LILKA_FREE_MODEL_NAME)).toHaveLength(1);
  });

  it('converges a legacy provider row to the free facade', async () => {
    const { seed, store } = makeSeed();
    (store.get(ProviderEntity) ?? []).push({
      id: 'legacy',
      name: ProviderName.LILKA_FREE,
      baseUrl: '',
      billingMode: ProviderBillingMode.UNKNOWN,
      configurationRequired: true,
    } as ProviderEntity);

    const legacyModel = {
      id: 'preserved-model',
      name: LILKA_FREE_MODEL_NAME,
      provider: (store.get(ProviderEntity) ?? [])[0],
      executionSequence: [{ type: 'acp', id: 'user-connection' }],
    };
    (store.get(ModelEntity) ?? []).push(legacyModel);
    const { provider, model } = await seed.seed();

    expect(provider.name).toBe('custom-models');
    expect(model.id).toBe('preserved-model');
    expect(model.executionSequence).toEqual([{ type: 'acp', id: 'user-connection' }]);
    expect((store.get(ProviderEntity) ?? []).some((entry) => entry.name === ProviderName.LILKA_FREE)).toBe(false);
    expect(provider.billingMode).toBe(ProviderBillingMode.UNKNOWN);
    expect(provider.configurationRequired).toBe(false);
  });
});
