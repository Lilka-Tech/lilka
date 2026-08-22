import { describe, expect, it } from 'bun:test';
import { TestAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/test-acp-provider.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const providerId = '00000000-0000-0000-0000-000000000502' as UUID;

describe('TestAcpProviderUseCase', () => {
  it('clears lastTestError when handshake succeeds', async () => {
    let updatePayload: Record<string, unknown> | null = null;

    const useCase = new TestAcpProviderUseCase(
      loggerStub,
      {
        findById: async () => ({
          id: providerId,
          name: 'Codex',
          command: 'npx',
          args: ['-y', 'codex'],
          envData: {},
          lastTestError: 'old failure',
        }),
        update: async (_id, data) => {
          updatePayload = data as Record<string, unknown>;
          return { id: providerId, ...data };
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

    const result = await useCase.execute(providerId);

    expect(updatePayload?.lastTestStatus).toBe('ok');
    expect(updatePayload?.lastTestError).toBeNull();
    expect(result.ok).toBe(true);
  });

  it('persists handshake error when discovery fails', async () => {
    let updatePayload: Record<string, unknown> | null = null;

    const useCase = new TestAcpProviderUseCase(
      loggerStub,
      {
        findById: async () => ({
          id: providerId,
          name: 'Codex',
          command: 'npx',
          args: [],
          envData: null,
        }),
        update: async (_id, data) => {
          updatePayload = data as Record<string, unknown>;
          return { id: providerId, ...data };
        },
      } as any,
      {
        discoverOptions: async () => ({
          ok: false,
          error: 'process exited',
          configOptions: [],
          modes: null,
        }),
      } as any,
    );

    const result = await useCase.execute(providerId);

    expect(updatePayload?.lastTestStatus).toBe('error');
    expect(updatePayload?.lastTestError).toBe('process exited');
    expect(result.error).toBe('process exited');
  });
});
