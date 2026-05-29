import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

function createMockCustomFactory() {
  return {
    create: (params: any) => ({ modelId: params.modelName, provider: params.providerName }) as any,
  };
}

describe('AiPort', () => {
  it('delegates to custom factory for unsupported provider', () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);

    const model = port.getModelInstance({
      name: 'test-model',
      provider: { name: 'unknown', apiKey: '', authFields: [] },
    } as any);

    expect(model).toBeDefined();
    expect((model as any).provider).toBe('unknown');
  });

  it('creates custom OpenAI-compatible models for unknown providers with base URL', () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);

    const model = port.getModelInstance({
      name: 'test-model',
      provider: {
        name: 'unknown',
        apiKey: 'key',
        baseUrl: 'http://test',
        authFields: [{ target: 'header', name: 'x-api-key', value: 'key' }],
      },
    } as any);

    expect(model).toBeDefined();
    expect((model as any).modelId).toBe('test-model');
  });

  it('has a factory entry for every ProviderName enum value', () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);
    const factoryMap = (port as any).providerFactories as Record<string, unknown>;
    const allProviders = Object.values(ProviderName);

    for (const provider of allProviders) {
      expect(factoryMap[provider]).toBeDefined();
      expect(typeof factoryMap[provider]).toBe('function');
    }
  });

  it('factory map contains no extra keys beyond ProviderName values', () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);
    const factoryMap = (port as any).providerFactories as Record<string, unknown>;
    const allProviderValues = new Set(Object.values(ProviderName) as string[]);
    const factoryKeys = Object.keys(factoryMap);

    for (const key of factoryKeys) {
      expect(allProviderValues.has(key)).toBe(true);
    }
  });

  it('factory map size matches ProviderName enum size', () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);
    const factoryMap = (port as any).providerFactories as Record<string, unknown>;
    const allProviders = Object.values(ProviderName);

    expect(Object.keys(factoryMap).length).toBe(allProviders.length);
  });
});
