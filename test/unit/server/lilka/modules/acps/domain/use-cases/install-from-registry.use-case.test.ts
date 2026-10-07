import { describe, expect, it } from 'bun:test';
import { InstallFromRegistryUseCase } from '@/server/lilka/acps/domain/use-cases/install-from-registry.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const providerId = '00000000-0000-0000-0000-000000000501' as UUID;

describe('InstallFromRegistryUseCase', () => {
  it('reuses installed commands and credentials for free setup without reinstalling or replacing them', async () => {
    const stored = { id: providerId, registryId: 'kilo', name: 'Kilo', command: 'custom-kilo', args: ['acp'], envData: { SYNTHETIC_KEY: 'local-test-key' } };
    const updates: any[] = [];
    let discovered: any;
    const useCase = new InstallFromRegistryUseCase(
      loggerStub,
      {
        resolveInstallSpec: async () => {
          throw new Error('must not resolve a fresh install');
        },
      } as any,
      {} as any,
      {
        findByRegistryId: async () => stored,
        update: async (_id: string, data: any) => {
          updates.push(data);
          return { ...stored, ...data };
        },
      } as any,
      {
        discoverOptions: async (params: any) => {
          discovered = params;
          return { ok: true };
        },
      } as any,
    );
    const result = await useCase.execute('kilo', { reuseInstalled: true });
    expect(result.envData).toEqual(stored.envData);
    expect(discovered).toEqual({
      acpCommand: 'custom-kilo',
      acpArgs: '["acp"]',
      acpEnv: '{"SYNTHETIC_KEY":"local-test-key"}',
      authenticationTimeoutMs: 600_000,
    });
    expect(updates).toHaveLength(1);
    expect(updates[0]).not.toHaveProperty('command');
    expect(updates[0]).not.toHaveProperty('envData');
  });

  it('creates an npx provider and stores handshake test status', async () => {
    let createdPayload: Record<string, unknown> | null = null;
    let testUpdatePayload: Record<string, unknown> | null = null;

    const useCase = new InstallFromRegistryUseCase(
      loggerStub,
      {
        resolveInstallSpec: async () => ({
          registryId: 'codex-acp',
          name: 'Codex',
          version: '1.1.9',
          command: 'npx',
          args: ['-y', '@agentclientprotocol/codex-acp@1.1.9'],
          envData: {},
          distributionType: 'npx' as const,
        }),
        findRegistryAgent: async () => null,
        getBinaryPlatformSpec: () => {
          throw new Error('not expected');
        },
      } as any,
      {
        installBinary: async () => {
          throw new Error('not expected');
        },
      } as any,
      {
        findByRegistryId: async () => null,
        create: async (data) => {
          createdPayload = data as Record<string, unknown>;
          return { id: providerId, ...data };
        },
        update: async (_id, data) => {
          testUpdatePayload = data as Record<string, unknown>;
          return { id: providerId, ...createdPayload, ...data };
        },
      } as any,
      {
        discoverOptions: async () => ({
          ok: true,
          configOptions: [],
          modes: null,
        }),
      } as any,
    );

    const result = await useCase.execute('codex-acp');

    expect(createdPayload?.command).toBe('npx');
    expect(createdPayload?.registryId).toBe('codex-acp');
    expect(testUpdatePayload?.lastTestStatus).toBe('ok');
    expect(testUpdatePayload?.lastTestError).toBeNull();
    expect(result.id).toBe(providerId);
  });

  it('updates an existing provider when registry id is already installed', async () => {
    let updateCount = 0;
    let created = false;

    const useCase = new InstallFromRegistryUseCase(
      loggerStub,
      {
        resolveInstallSpec: async () => ({
          registryId: 'codex-acp',
          name: 'Codex',
          version: '1.1.9',
          command: 'npx',
          args: ['-y', '@agentclientprotocol/codex-acp@1.1.9'],
          envData: {},
          distributionType: 'npx' as const,
        }),
        findRegistryAgent: async () => null,
        getBinaryPlatformSpec: () => {
          throw new Error('not expected');
        },
      } as any,
      { installBinary: async () => ({ command: '', args: [], envData: {} }) } as any,
      {
        findByRegistryId: async () => ({ id: providerId, name: 'Codex', command: 'old' }),
        create: async () => {
          created = true;
          throw new Error('should not create');
        },
        update: async (_id, data) => {
          updateCount += 1;
          return { id: providerId, ...data };
        },
      } as any,
      {
        discoverOptions: async () => ({
          ok: false,
          error: 'spawn failed',
          configOptions: [],
          modes: null,
        }),
      } as any,
    );

    const result = await useCase.execute('codex-acp');

    expect(created).toBe(false);
    expect(updateCount).toBe(2);
    expect(result.lastTestStatus).toBe('error');
    expect(result.lastTestError).toBe('spawn failed');
  });
});
