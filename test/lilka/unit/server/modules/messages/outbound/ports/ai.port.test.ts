import { describe, expect, it } from 'bun:test';
import { AiPort } from '@/server/modules/lilka/messages/outbound/ports/ai.port';
import { ProviderName } from '@/server/shared/common/enums/provider-name.enum';

describe('AiPort', () => {
  it('throws for unsupported provider', () => {
    const port = new AiPort();

    expect(() =>
      port.getModelInstance({
        name: 'test-model',
        provider: { name: 'unknown', baseUrl: 'http://test', apiKey: '' },
      } as any),
    ).toThrow('not supported');
  });

  it('has a factory entry for every ProviderName enum value', () => {
    const port = new AiPort();
    const factoryMap = (port as any).factoryMap as Record<string, unknown>;
    const allProviders = Object.values(ProviderName);

    for (const provider of allProviders) {
      expect(factoryMap[provider]).toBeDefined();
      expect(typeof factoryMap[provider]).toBe('function');
    }
  });

  it('factory map contains no extra keys beyond ProviderName values', () => {
    const port = new AiPort();
    const factoryMap = (port as any).factoryMap as Record<string, unknown>;
    const allProviderValues = new Set(Object.values(ProviderName) as string[]);
    const factoryKeys = Object.keys(factoryMap);

    for (const key of factoryKeys) {
      expect(allProviderValues.has(key)).toBe(true);
    }
  });

  it('factory map size matches ProviderName enum size', () => {
    const port = new AiPort();
    const factoryMap = (port as any).factoryMap as Record<string, unknown>;
    const allProviders = Object.values(ProviderName);

    expect(Object.keys(factoryMap).length).toBe(allProviders.length);
  });
});
