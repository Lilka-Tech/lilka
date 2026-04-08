import { describe, expect, it } from 'bun:test';
import { AiPort } from '@/server/modules/lilka/messages/outbound/ports/ai.port';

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
});
