import { describe, expect, it, mock } from 'bun:test';
import { UpdateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/update-acp-provider.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const providerId = '00000000-0000-0000-0000-000000000503' as UUID;

describe('UpdateAcpProviderUseCase', () => {
  it('validates candidate before changing command configuration', async () => {
    let updatePayload: Record<string, unknown> | null = null;

    const useCase = new UpdateAcpProviderUseCase(
      loggerStub,
      {
        findById: async () => ({ id: providerId, command: 'old', args: [] }),
        updateIfUnchanged: async (_id, _expected, data) => {
          updatePayload = data as Record<string, unknown>;
          return { id: providerId, ...data };
        },
      } as any,
      { discoverOptions: async () => ({ ok: true }) } as any,
    );

    await useCase.execute(providerId, {
      command: 'npx',
      args: ['-y', 'codex'],
    });

    expect(updatePayload?.lastTestStatus).toBe('ok');
    expect(updatePayload?.lastTestError).toBeNull();
    expect(updatePayload?.lastTestedAt).toBeInstanceOf(Date);
  });

  it('keeps test status when updating non-runtime fields', async () => {
    let updatePayload: Record<string, unknown> | null = null;

    const useCase = new UpdateAcpProviderUseCase(
      loggerStub,
      {
        findById: async () => ({ id: providerId, command: 'old', args: [] }),
        updateIfUnchanged: async (_id, _expected, data) => {
          updatePayload = data as Record<string, unknown>;
          return { id: providerId, ...data };
        },
      } as any,
      { discoverOptions: async () => ({ ok: true }) } as any,
    );

    await useCase.execute(providerId, { name: 'Renamed provider' });

    expect(updatePayload?.lastTestStatus).toBeUndefined();
    expect(updatePayload?.lastTestError).toBeUndefined();
  });
});

it('preserves a working ACP when replacement handshake fails without exposing env secrets', async () => {
  const update = mock(async () => ({}));
  const useCase = new UpdateAcpProviderUseCase(
    loggerStub,
    { findById: async () => ({ id: providerId, command: 'working', envData: { KEY: 'original' } }), updateIfUnchanged: update } as any,
    { discoverOptions: async () => ({ ok: false, error: 'secret-vendor-error' }) } as any,
  );
  await expect(useCase.execute(providerId, { command: 'broken', envData: { KEY: 'candidate' } })).rejects.toThrow('preservada');
  expect(update).not.toHaveBeenCalled();
});

it('preserves selected environment values, replaces explicitly supplied keys and removes omitted keys', async () => {
  let saved: any;
  const original = { id: providerId, command: 'working', args: [], envData: { KEEP: 'old-keep', REPLACE: 'old-value', DROP: 'old-drop' } };
  let probed: any;
  const useCase = new UpdateAcpProviderUseCase(
    loggerStub,
    {
      findById: async () => original,
      updateIfUnchanged: async (_id: unknown, expected: unknown, data: any) => {
        expect(expected).toBe(original);
        saved = data;
        return { ...original, ...data };
      },
    } as any,
    {
      discoverOptions: async (input: any) => {
        probed = JSON.parse(input.acpEnv);
        return { ok: true };
      },
    } as any,
  );
  await useCase.execute(providerId, { preserveEnvKeys: ['KEEP', 'REPLACE'], envData: { REPLACE: 'new-value', NEW: 'new-secret' } });
  expect(probed).toEqual({ KEEP: 'old-keep', REPLACE: 'new-value', NEW: 'new-secret' });
  expect(saved.envData).toEqual(probed);
  expect(saved).not.toHaveProperty('preserveEnvKeys');
});
it('rejects unknown preserved keys without probing or changing any connection', async () => {
  const update = mock();
  const discoverOptions = mock();
  const useCase = new UpdateAcpProviderUseCase(
    loggerStub,
    { findById: async () => ({ id: providerId, command: 'working', envData: { OWN: 'qa' } }), updateIfUnchanged: update } as any,
    { discoverOptions } as any,
  );
  await expect(useCase.execute(providerId, { preserveEnvKeys: ['FOREIGN'] })).rejects.toThrow('no longer exists');
  expect(discoverOptions).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});
it('supports deliberate legacy replacement and explicit removal of all saved keys', async () => {
  for (const changes of [{ envData: { NEW: 'replacement' } }, { preserveEnvKeys: [] }]) {
    let saved: any;
    const original = { id: providerId, command: 'working', envData: { OLD: 'stored' } };
    const useCase = new UpdateAcpProviderUseCase(
      loggerStub,
      {
        findById: async () => original,
        updateIfUnchanged: async (_id: unknown, _expected: unknown, data: any) => {
          saved = data;
          return { ...original, ...data };
        },
      } as any,
      { discoverOptions: async () => ({ ok: true }) } as any,
    );
    await useCase.execute(providerId, changes);
    expect(saved.envData).toEqual('envData' in changes ? { NEW: 'replacement' } : {});
  }
});
