import { describe, expect, it } from 'bun:test';
import {
  OPENROUTER_PROVIDER_MAP,
  OpenRouterProviderMapHelper,
} from '@/server/lilka/models/outbound/seed/openrouter-provider-map.config';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

describe('OpenRouter Provider Map', () => {
  it('maps openai to openai', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.OPENAI]).toBe('openai');
  });

  it('maps anthropic to anthropic', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.ANTHROPIC]).toBe('anthropic');
  });

  it('maps google to google', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.GOOGLE]).toBe('google');
  });

  it('maps mistral to mistralai', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.MISTRAL]).toBe('mistralai');
  });

  it('maps grok to x-ai', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.GROK]).toBe('x-ai');
  });

  it('does not map local providers', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.OLLAMA]).toBeUndefined();
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.LMSTUDIO]).toBeUndefined();
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.LLAMACPP]).toBeUndefined();
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.VLLM]).toBeUndefined();
  });
});

describe('toOpenRouterId', () => {
  it('builds openrouter id from provider and model name', () => {
    expect(OpenRouterProviderMapHelper.toOpenRouterId(ProviderName.OPENAI, 'gpt-4o')).toBe(
      'openai/gpt-4o',
    );
  });

  it('returns null for unmapped providers', () => {
    expect(OpenRouterProviderMapHelper.toOpenRouterId(ProviderName.OLLAMA, 'llama3')).toBeNull();
  });

  it('uses mapped prefix for mistral', () => {
    expect(
      OpenRouterProviderMapHelper.toOpenRouterId(ProviderName.MISTRAL, 'mistral-large-latest'),
    ).toBe('mistralai/mistral-large-latest');
  });
});
