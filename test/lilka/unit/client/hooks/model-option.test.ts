import { describe, expect, it } from 'bun:test';

describe('model-option helpers', () => {
  it('maps a model dto into a model option with provider fallback', async () => {
    const { toModelOption } = await import('@/client/lilka/hooks/model-option.js');

    expect(
      toModelOption({
        id: 'model-1',
        name: 'gpt-test',
        provider: { name: 'openai' },
      } as any),
    ).toEqual({
      id: 'model-1',
      name: 'gpt-test',
      providerName: 'openai',
    });

    expect(
      toModelOption({
        id: 'model-2',
        name: 'unknown-model',
        provider: null,
      } as any),
    ).toEqual({
      id: 'model-2',
      name: 'unknown-model',
      providerName: 'unknown',
    });
  });
});
