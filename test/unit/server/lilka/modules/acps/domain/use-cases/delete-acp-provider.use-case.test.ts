import { describe, expect, it } from 'bun:test';
import { DeleteAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/delete-acp-provider.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const providerId = '00000000-0000-0000-0000-000000000504' as UUID;

describe('DeleteAcpProviderUseCase', () => {
  it('removes install directory when provider has registryId', async () => {
    const removedRegistryIds: string[] = [];

    const useCase = new DeleteAcpProviderUseCase(
      loggerStub,
      {
        delete: async () => ({
          id: providerId,
          name: 'Codex',
          command: 'npx',
          registryId: 'codex-acp',
        }),
      } as any,
      {
        removeInstall: async (registryId: string) => {
          removedRegistryIds.push(registryId);
        },
      } as any,
    );

    await useCase.execute(providerId);

    expect(removedRegistryIds).toEqual(['codex-acp']);
  });

  it('skips install cleanup when provider has no registryId', async () => {
    let removeInstallCalled = false;

    const useCase = new DeleteAcpProviderUseCase(
      loggerStub,
      {
        delete: async () => ({
          id: providerId,
          name: 'Custom CLI',
          command: '/usr/local/bin/my-agent',
        }),
      } as any,
      {
        removeInstall: async () => {
          removeInstallCalled = true;
        },
      } as any,
    );

    await useCase.execute(providerId);

    expect(removeInstallCalled).toBe(false);
  });
});
