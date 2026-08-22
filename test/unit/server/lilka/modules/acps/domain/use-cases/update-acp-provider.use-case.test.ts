import { describe, expect, it } from 'bun:test';
import { UpdateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/update-acp-provider.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const loggerStub = { info: () => {}, debug: () => {} } as any;
const providerId = '00000000-0000-0000-0000-000000000503' as UUID;

describe('UpdateAcpProviderUseCase', () => {
  it('resets test status when command configuration changes', async () => {
    let updatePayload: Record<string, unknown> | null = null;

    const useCase = new UpdateAcpProviderUseCase(loggerStub, {
      update: async (_id, data) => {
        updatePayload = data as Record<string, unknown>;
        return { id: providerId, ...data };
      },
    } as any);

    await useCase.execute(providerId, {
      command: 'npx',
      args: ['-y', 'codex'],
    });

    expect(updatePayload?.lastTestStatus).toBeNull();
    expect(updatePayload?.lastTestError).toBeNull();
    expect(updatePayload?.lastTestedAt).toBeNull();
  });

  it('keeps test status when updating non-runtime fields', async () => {
    let updatePayload: Record<string, unknown> | null = null;

    const useCase = new UpdateAcpProviderUseCase(loggerStub, {
      update: async (_id, data) => {
        updatePayload = data as Record<string, unknown>;
        return { id: providerId, ...data };
      },
    } as any);

    await useCase.execute(providerId, { name: 'Renamed provider' });

    expect(updatePayload?.lastTestStatus).toBeUndefined();
    expect(updatePayload?.lastTestError).toBeUndefined();
  });
});
