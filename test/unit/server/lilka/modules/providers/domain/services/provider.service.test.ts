import { describe, expect, it } from 'bun:test';
import { ProviderService } from '@/server/lilka/providers/domain/services/provider.service';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ProviderService (facade)', () => {
  const buildFacade = (overrides: Partial<Record<string, any>> = {}) => {
    const calls: Record<string, any[]> = {};
    const track = (name: string, result: any) => ({
      execute: (...args: any[]) => {
        calls[name] = args;
        return Promise.resolve(result);
      },
    });

    const service = new ProviderService(
      createPinoLoggerMock() as any,
      overrides.queryProviders ?? (track('queryProviders', []) as any),
      overrides.queryProviderById ?? (track('queryProviderById', null) as any),
      overrides.createProvider ?? (track('createProvider', { id: 'p-1' }) as any),
      overrides.updateProvider ?? (track('updateProvider', { id: 'p-1' }) as any),
      overrides.deleteProvider ?? (track('deleteProvider', undefined) as any),
      overrides.syncAllModels ?? (track('syncAllModels', { synced: 0, failed: [] }) as any),
    );

    return { service, calls };
  };

  it('delegates queryProviders to the use-case', async () => {
    const { service } = buildFacade();
    const providers = await service.queryProviders();
    expect(providers).toEqual([]);
  });

  it('delegates createProvider to the use-case and forwards payload', async () => {
    let receivedArgs: any[] = [];
    const createProvider = {
      execute: (...args: any[]) => {
        receivedArgs = args;
        return Promise.resolve({ id: 'p-1', name: ProviderName.OPENAI });
      },
    };
    const { service } = buildFacade({ createProvider: createProvider as any });

    const result = await service.createProvider({
      name: ProviderName.OPENAI,
      baseUrl: 'https://api.openai.com',
    });
    expect(receivedArgs[0].name).toBe(ProviderName.OPENAI);
    expect(result).toEqual({ id: 'p-1', name: ProviderName.OPENAI } as any);
  });

  it('delegates deleteProvider to the use-case', async () => {
    const captured: { id: string | null } = { id: null };
    const deleteProvider = {
      execute: (id: string) => {
        captured.id = id;
        return Promise.resolve();
      },
    };
    const { service } = buildFacade({ deleteProvider: deleteProvider as any });

    await service.deleteProvider('abc');
    expect(captured.id).toBe('abc');
  });
});
