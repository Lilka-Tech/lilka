import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('AiPort', () => {
  it('throws for unsupported provider without base URL', () => {
    const port = new AiPort(createPinoLoggerMock() as any);

    expect(() =>
      port.getModelInstance({
        name: 'test-model',
        provider: { name: 'unknown', apiKey: '' },
      } as any),
    ).toThrow('not supported');
  });

  it('creates custom OpenAI-compatible models for unknown providers with base URL', () => {
    const port = new AiPort(createPinoLoggerMock() as any);

    const model = port.getModelInstance({
      name: 'test-model',
      provider: {
        name: 'unknown',
        baseUrl: 'http://test',
        authFields: [{ target: 'header', name: 'x-api-key', value: 'key' }],
      },
    });

    expect(model).toBeDefined();
    expect((model as { modelId: string }).modelId).toBe('test-model');
  });

  it('has a factory entry for every ProviderName enum value', () => {
    const port = new AiPort(createPinoLoggerMock() as any);
    const factoryMap = (port as any).factoryMap as Record<string, unknown>;
    const allProviders = Object.values(ProviderName);

    for (const provider of allProviders) {
      expect(factoryMap[provider]).toBeDefined();
      expect(typeof factoryMap[provider]).toBe('function');
    }
  });

  it('factory map contains no extra keys beyond ProviderName values', () => {
    const port = new AiPort(createPinoLoggerMock() as any);
    const factoryMap = (port as any).factoryMap as Record<string, unknown>;
    const allProviderValues = new Set(Object.values(ProviderName) as string[]);
    const factoryKeys = Object.keys(factoryMap);

    for (const key of factoryKeys) {
      expect(allProviderValues.has(key)).toBe(true);
    }
  });

  it('factory map size matches ProviderName enum size', () => {
    const port = new AiPort(createPinoLoggerMock() as any);
    const factoryMap = (port as any).factoryMap as Record<string, unknown>;
    const allProviders = Object.values(ProviderName);

    expect(Object.keys(factoryMap).length).toBe(allProviders.length);
  });
});
