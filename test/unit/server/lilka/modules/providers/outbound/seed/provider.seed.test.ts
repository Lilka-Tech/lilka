import { describe, expect, it } from 'bun:test';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('ProvidersSeed', () => {
  const loggerMock = { info: () => {} };

  it('seeds provider records without proactive model discovery on bootstrap', async () => {
    const created: string[] = [];
    const queryProvidersUseCase = {
      execute: async () => [{ id: 'existing-ollama', name: ProviderName.OLLAMA, baseUrl: 'http://localhost:11434/v1' }],
    };
    const createProviderUseCase = {
      execute: async (data: { name: string; baseUrl: string }) => {
        created.push(data.name);
        return { id: `provider-${data.name}`, ...data };
      },
    };

    const seed = new ProvidersSeed(loggerMock as any, queryProvidersUseCase as any, createProviderUseCase as any);

    await seed.seed();

    expect(created).toContain(ProviderName.OPENAI);
    expect(created).not.toContain(ProviderName.OLLAMA);
  });
});
