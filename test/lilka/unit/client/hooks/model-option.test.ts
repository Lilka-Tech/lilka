import { describe, expect, it } from 'bun:test';

describe('model-option helpers', () => {
  it('maps a model dto into a model option with provider fallback', async () => {
    const { toModelOption } = await import('@/client/lilka/features/cowork/hooks/model-option.js');

    expect(
      toModelOption({
        id: 'model-1',
        name: 'gpt-test',
        provider: { name: 'openai' },
        inputModalities: ['text'],
        outputModalities: ['text'],
      } as any),
    ).toEqual({
      id: 'model-1',
      name: 'gpt-test',
      providerName: 'openai',
      inputModalities: ['text'],
      outputModalities: ['text'],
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
      inputModalities: [],
      outputModalities: [],
    });
  });
});
