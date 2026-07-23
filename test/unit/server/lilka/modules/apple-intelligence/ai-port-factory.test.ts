import { describe, expect, it, mock } from 'bun:test';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';

const mockLogger = {
  info: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
} as any;
const mockCustomFactory = { create: mock(() => ({})) } as any;

describe('AiPort - Apple Intelligence factory', () => {
  it('has a factory registered for APPLE_INTELLIGENCE provider', () => {
    const aiPort = new AiPort(mockLogger, mockCustomFactory);
    const factories = (aiPort as any).providerFactories;

    expect(factories[ProviderName.APPLE_INTELLIGENCE]).toBeDefined();
    expect(typeof factories[ProviderName.APPLE_INTELLIGENCE]).toBe('function');
  });

  it('creates a model instance for a dynamically discovered Apple Intelligence model without throwing', () => {
    const aiPort = new AiPort(mockLogger, mockCustomFactory);

    // The factory should create an OpenAI-compatible model pointing to local server
    const model = aiPort.getModelInstance({
      name: 'apple-foundationmodel',
      provider: {
        name: ProviderName.APPLE_INTELLIGENCE,
        apiKey: '',
        baseUrl: 'http://localhost:8080/v1',
        authFields: [],
      },
    });

    expect(model).toBeDefined();
    expect(model.modelId).toBe('apple-foundationmodel');
  });
});
