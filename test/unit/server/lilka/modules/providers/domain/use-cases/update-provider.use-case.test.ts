import { describe, expect, it } from 'bun:test';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('UpdateProviderUseCase', () => {
  const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };

  it('rejects blank and reserved identity changes before persistence or model sync', async () => {
    let writes = 0;
    let syncs = 0;
    let name = ProviderName.OPENAI as string;
    const useCase = new UpdateProviderUseCase(
      loggerMock as any,
      {
        update: async () => {
          writes++;
        },
      } as any,
      {
        seedModels: async () => {
          syncs++;
        },
        clearPricing: async () => {
          syncs++;
        },
      } as any,
      { execute: async () => ({ id: 'p-1', name }) } as any,
    );
    await expect(useCase.execute({ id: 'p-1', name: 'renamed-system' })).rejects.toThrow('provider de sistema');
    await expect(useCase.execute({ id: 'p-1', name: '   ' })).rejects.toThrow('vazio');
    name = 'custom';
    await expect(useCase.execute({ id: 'p-1', name: 'OPENAI' })).rejects.toThrow('provider de sistema');
    expect(writes).toBe(0);
    expect(syncs).toBe(0);
  });

  it('returns null when the provider does not exist', async () => {
    const queryByIdMock = { execute: async () => null };
    const repoMock = { update: async () => {} };
    const modelSyncMock = { seedModels: async () => {} };

    const useCase = new UpdateProviderUseCase(loggerMock as any, repoMock as any, modelSyncMock as any, queryByIdMock as any);

    const result = await useCase.execute({ id: 'missing', name: ProviderName.OPENAI });
    expect(result).toBeNull();
  });

  it('re-seeds models when apiKey changes on a remote provider', async () => {
    const existing = {
      id: 'p-1',
      name: ProviderName.OPENAI,
      baseUrl: 'https://a',
      apiKey: 'old',
    };
    const updated = { ...existing, apiKey: 'new' };
    let seedArgs: any = null;
    let updateArgs: any = null;

    let lookupCall = 0;
    const queryByIdMock = {
      execute: async () => {
        lookupCall += 1;
        return lookupCall === 1 ? existing : updated;
      },
    };
    const repoMock = {
      update: async (id: string, payload: any) => {
        updateArgs = { id, payload };
      },
    };
    const modelSyncMock = {
      seedModels: async (id: string, config: any, apiKey?: string) => {
        seedArgs = { id, config, apiKey };
      },
    };

    const useCase = new UpdateProviderUseCase(loggerMock as any, repoMock as any, modelSyncMock as any, queryByIdMock as any);

    const result = await useCase.execute({ id: 'p-1', apiKey: 'new' });

    expect(result).toEqual(updated as any);
    expect(updateArgs.id).toBe('p-1');
    expect(updateArgs.payload.apiKey).toBe('new');
    expect(seedArgs).not.toBeNull();
    expect(seedArgs.id).toBe('p-1');
    expect(seedArgs.apiKey).toBe('new');
  });

  it('does not re-seed models when nothing relevant changed', async () => {
    const existing = {
      id: 'p-1',
      name: ProviderName.OPENAI,
      baseUrl: 'https://a',
      apiKey: 'k',
    };
    let seedCalled = false;

    const queryByIdMock = { execute: async () => existing };
    const repoMock = { update: async () => {} };
    const modelSyncMock = {
      seedModels: async () => {
        seedCalled = true;
      },
    };

    const useCase = new UpdateProviderUseCase(loggerMock as any, repoMock as any, modelSyncMock as any, queryByIdMock as any);

    await useCase.execute({ id: 'p-1', baseUrl: 'https://a' });
    expect(seedCalled).toBe(false);
  });

  it('clears model prices when a provider becomes local', async () => {
    const existing = { id: 'p-1', name: 'custom', baseUrl: 'https://a', billingMode: ProviderBillingMode.METERED };
    const updated = { ...existing, billingMode: ProviderBillingMode.LOCAL };
    let lookupCall = 0;
    let clearedProviderId: string | null = null;
    const useCase = new UpdateProviderUseCase(
      loggerMock as any,
      { update: async () => {} } as any,
      {
        seedModels: async () => {},
        clearPricing: async (providerId: string) => {
          clearedProviderId = providerId;
        },
      } as any,
      { execute: async () => (++lookupCall === 1 ? existing : updated) } as any,
    );

    expect(await useCase.execute({ id: 'p-1', billingMode: ProviderBillingMode.LOCAL })).toEqual(updated as any);
    expect(clearedProviderId).toBe('p-1');
  });
});

it('preserves a masked credential while editing metadata and replaces or removes other fields', async () => {
  const original = {
    id: 'p-1',
    name: 'custom',
    authFields: [
      { target: 'header', name: 'Authorization', value: 'fixture-secret', prefix: 'Bearer ' },
      { target: 'query', name: 'tenant', value: 'old' },
    ],
  };
  let payload: any;
  const useCase = new UpdateProviderUseCase(
    { info() {} } as any,
    {
      update: async (_id: string, next: any) => {
        payload = next;
      },
    } as any,
    {} as any,
    { execute: async () => original } as any,
  );
  await useCase.execute({
    id: original.id,
    authFields: [
      { target: 'header' as any, name: 'X-Authorization', prefix: 'Token ', preserveValueFrom: { target: 'header', name: 'Authorization' } },
      { target: 'query' as any, name: 'tenant', value: 'new' },
    ],
  });
  expect(payload.authFields).toEqual([
    { target: 'header', name: 'X-Authorization', value: 'fixture-secret', prefix: 'Token ' },
    { target: 'query', name: 'tenant', value: 'new' },
  ]);
  expect(JSON.stringify(payload)).not.toContain('preserveValueFrom');
  await useCase.execute({ id: original.id, authFields: [] });
  expect(payload.authFields).toEqual([]);
});

it('rejects an unknown masked credential reference before writing', async () => {
  let writes = 0;
  const useCase = new UpdateProviderUseCase(
    { info() {} } as any,
    {
      update: async () => {
        writes++;
      },
    } as any,
    {} as any,
    { execute: async () => ({ id: 'p-1', name: 'custom', authFields: [] }) } as any,
  );
  await expect(
    useCase.execute({ id: 'p-1', authFields: [{ target: 'header' as any, name: 'Authorization', preserveValueFrom: { target: 'header', name: 'gone' } }] }),
  ).rejects.toThrow('credencial preservada');
  expect(writes).toBe(0);
});

it('accepts masked-reference patches at the native DTO boundary and never permits them during creation', async () => {
  const { UpdateProviderSchema, CreateProviderSchema } = await import('@/server/lilka/providers/inbound/dtos/provider.dto');
  const patch = { target: 'header', name: 'Authorization', preserveValueFrom: { target: 'header', name: 'Authorization' } };
  expect(UpdateProviderSchema.parse({ id: 'b22d19a8-231c-4a77-9211-0899e8abc111', authFields: [patch] }).authFields?.[0]).toEqual(patch);
  expect(
    UpdateProviderSchema.safeParse({ id: 'b22d19a8-231c-4a77-9211-0899e8abc111', authFields: [{ target: 'header', name: 'Authorization' }] }).success,
  ).toBe(false);
  expect(CreateProviderSchema.safeParse({ name: 'fixture', baseUrl: 'https://example.test', authFields: [patch] }).success).toBe(false);
});

describe('UpdateProviderUseCase named keys', () => {
  const logger = { info() {}, debug() {} };
  const stored = { id: 'p-1', name: 'custom', apiKey: 'primary', credentials: [{ id: 'key-1', name: 'Work', apiKey: 'secret' }] };
  it('preserves an existing key when renaming and never changes the primary key', async () => {
    let payload: any;
    const useCase = new UpdateProviderUseCase(
      logger as any,
      {
        update: async (_id: string, value: any) => {
          payload = value;
        },
      } as any,
      {} as any,
      { execute: async () => stored } as any,
    );
    await useCase.execute({ id: 'p-1', credentials: [{ id: 'key-1', name: 'Personal' }] });
    expect(payload.credentials).toEqual([{ id: 'key-1', name: 'Personal', apiKey: 'secret' }]);
    expect(payload.apiKey).toBeUndefined();
  });
  it('rejects a missing explicit key instead of falling back to the primary', async () => {
    let writes = 0;
    const useCase = new UpdateProviderUseCase(
      logger as any,
      {
        update: async () => {
          writes++;
        },
      } as any,
      {} as any,
      { execute: async () => stored } as any,
    );
    await expect(useCase.execute({ id: 'p-1', credentials: [{ id: 'unknown', name: 'Work' }] })).rejects.toThrow('Informe sua chave');
    expect(writes).toBe(0);
  });
});

it('marks a provider configured when adding only named keys without selecting an identity for model sync', async () => {
  let payload: any;
  let syncs = 0;
  const stored = { id: 'provider', name: 'openai', baseUrl: 'https://example.invalid', configurationRequired: true };
  const useCase = new UpdateProviderUseCase(
    { info() {} } as any,
    {
      update: async (_id: string, value: any) => {
        payload = value;
      },
    } as any,
    {
      seedModels: async () => {
        syncs++;
      },
    } as any,
    { execute: async () => stored } as any,
  );
  await useCase.execute({ id: 'provider', credentials: [{ id: 'work', name: 'Work', apiKey: 'secret' }] });
  expect(payload.configurationRequired).toBe(false);
  expect(payload.apiKey).toBeUndefined();
  expect(syncs).toBe(0);
});

describe('imported blank credential slots', () => {
  it('configures one slot while preserving other empty slots and existing secrets', async () => {
    const existing = {
      id: 'provider',
      name: 'custom',
      configurationRequired: true,
      credentials: [
        { id: 'one', name: 'One', apiKey: '' },
        { id: 'two', name: 'Two', apiKey: '' },
        { id: 'three', name: 'Three', apiKey: 'local-secret' },
      ],
    };
    let written: any;
    const useCase = new UpdateProviderUseCase(
      { info() {}, debug() {} } as any,
      {
        update: async (_id: string, data: any) => {
          written = data;
        },
      } as any,
      {} as any,
      { execute: async () => existing } as any,
    );
    await useCase.execute({
      id: 'provider',
      credentials: [
        { id: 'one', name: 'One', apiKey: 'configured' },
        { id: 'two', name: 'Two' },
        { id: 'three', name: 'Three' },
      ],
    });
    expect(written.credentials.map((item: any) => item.apiKey)).toEqual(['configured', '', 'local-secret']);
  });
});
