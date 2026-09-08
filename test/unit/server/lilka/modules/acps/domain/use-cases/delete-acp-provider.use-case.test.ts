import { describe, expect, it } from 'bun:test';
import { DeleteAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/delete-acp-provider.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const providerId = '00000000-0000-0000-0000-000000000504' as UUID;

describe('DeleteAcpProviderUseCase', () => {
  it('keeps repository and filesystem untouched when a warm session still uses the provider', async () => {
    let writes = 0;
    const useCase = new DeleteAcpProviderUseCase(
      loggerStub,
      {
        delete: async () => {
          writes++;
        },
      } as any,
      {
        removeInstallAtomically: async () => {
          writes++;
        },
      } as any,
      {
        assertProviderAvailableForDeletion: () => {
          throw new Error('sessão ativa');
        },
      } as any,
    );
    await expect(useCase.execute(providerId)).rejects.toThrow('sessão ativa');
    expect(writes).toBe(0);
  });

  it('removes install directory when provider has registryId', async () => {
    const removedRegistryIds: string[] = [];

    const useCase = new DeleteAcpProviderUseCase(
      loggerStub,
      {
        delete: async (_id: unknown, callback: any) => {
          const provider = { id: providerId, name: 'Codex', command: 'npx', registryId: 'codex-acp' };
          return callback(provider, async () => provider, true);
        },
      } as any,
      {
        removeInstallAtomically: async (registryId: string, commit: () => Promise<unknown>) => {
          removedRegistryIds.push(registryId);
          return commit();
        },
      } as any,
      { assertProviderAvailableForDeletion: () => {} } as any,
    );

    await useCase.execute(providerId);

    expect(removedRegistryIds).toEqual(['codex-acp']);
  });

  it('skips install cleanup when provider has no registryId', async () => {
    let removeInstallCalled = false;

    const useCase = new DeleteAcpProviderUseCase(
      loggerStub,
      {
        delete: async (_id: unknown, callback: any) => {
          const provider = { id: providerId, name: 'Custom CLI', command: '/usr/local/bin/my-agent' };
          return callback(provider, async () => provider, true);
        },
      } as any,
      {
        removeInstallAtomically: async () => {
          removeInstallCalled = true;
        },
      } as any,
      { assertProviderAvailableForDeletion: () => {} } as any,
    );

    await useCase.execute(providerId);

    expect(removeInstallCalled).toBe(false);
  });
});
