import { describe, expect, it, mock } from 'bun:test';
import { TestProviderUseCase } from '@/server/lilka/providers/domain/use-cases/test-provider.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TestProviderUseCase', () => {
  it('returns error when provider is missing', async () => {
    const useCase = new TestProviderUseCase(createPinoLoggerMock() as any, { findById: async () => null } as any, {} as any);

    const result = await useCase.execute('missing-id');
    expect(result).toEqual({ ok: false, error: 'Provider not found.' });
  });

  it('delegates connection test to ModelsSeed', async () => {
    const testProviderConnection = mock(async () => ({ ok: true, modelCount: 3 }));
    const useCase = new TestProviderUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({
          id: 'provider-id',
          name: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          authFields: [],
        }),
      } as any,
      { testProviderConnection } as any,
    );

    const result = await useCase.execute('provider-id');
    expect(testProviderConnection).toHaveBeenCalledWith(
      {
        name: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        authFields: [],
      },
      'sk-test',
    );
    expect(result).toEqual({ ok: true, modelCount: 3 });
  });
});

it('tests and syncs only the explicitly selected named key without mutating the provider', async () => {
  const provider = {
    id: 'provider-id',
    name: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'primary',
    credentials: [
      { id: 'work', name: 'Work', apiKey: 'work-secret' },
      { id: 'personal', name: 'Personal', apiKey: 'personal-secret' },
    ],
    authFields: [{ target: 'header', name: 'Authorization', value: 'primary-header' }],
  };
  const testProviderConnection = mock(async () => ({ ok: true, modelCount: 2 }));
  const seedModels = mock(async () => undefined);
  const useCase = new TestProviderUseCase(
    createPinoLoggerMock() as any,
    { findById: async () => provider } as any,
    { testProviderConnection } as any,
    { seedModels } as any,
  );
  expect(await useCase.execute('provider-id', 'personal')).toEqual({ ok: true, modelCount: 2 });
  const config = { name: 'openai', baseUrl: provider.baseUrl, authFields: [] };
  expect(testProviderConnection).toHaveBeenCalledWith(config, 'personal-secret');
  expect(seedModels).toHaveBeenCalledWith('provider-id', config, 'personal-secret');
  expect(provider.apiKey).toBe('primary');
  expect(provider.authFields).toHaveLength(1);
});

it('rejects a removed key without trying the primary or another credential', async () => {
  const testProviderConnection = mock(async () => ({ ok: true }));
  const useCase = new TestProviderUseCase(
    createPinoLoggerMock() as any,
    { findById: async () => ({ name: 'openai', apiKey: 'primary', credentials: [{ id: 'other', apiKey: 'other-secret' }] }) } as any,
    { testProviderConnection } as any,
  );
  expect((await useCase.execute('provider-id', 'removed')).ok).toBe(false);
  expect(testProviderConnection).not.toHaveBeenCalled();
});

it('requires explicit selection for providers with only named keys', async () => {
  const testProviderConnection = mock(async () => ({ ok: true }));
  const useCase = new TestProviderUseCase(
    createPinoLoggerMock() as any,
    { findById: async () => ({ name: 'openai', credentials: [{ id: 'work', apiKey: 'secret' }] }) } as any,
    { testProviderConnection } as any,
  );
  const result = await useCase.execute('provider-id');
  expect(result.ok).toBe(false);
  expect(result.error).toContain('Selecione');
  expect(testProviderConnection).not.toHaveBeenCalled();
});

it('does not seed the catalog when the selected key fails', async () => {
  const seedModels = mock(async () => undefined);
  const useCase = new TestProviderUseCase(
    createPinoLoggerMock() as any,
    { findById: async () => ({ name: 'openai', credentials: [{ id: 'work', apiKey: 'secret' }] }) } as any,
    { testProviderConnection: async () => ({ ok: false, error: 'invalid key' }) } as any,
    { seedModels } as any,
  );
  expect((await useCase.execute('provider-id', 'work')).ok).toBe(false);
  expect(seedModels).not.toHaveBeenCalled();
});
