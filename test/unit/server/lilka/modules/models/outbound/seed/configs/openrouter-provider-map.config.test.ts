import { describe, expect, it } from 'bun:test';
import { OpenRouterProviderMap } from '@/server/lilka/models/outbound/seed/openrouter-provider-map.config';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('OpenRouter Provider Map', () => {
  it('maps openai to openai', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.OPENAI, 'gpt-4o')).toBe('openai/gpt-4o');
  });

  it('maps anthropic to anthropic', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.ANTHROPIC, 'claude-sonnet-4')).toBe('anthropic/claude-sonnet-4');
  });

  it('maps google to google', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.GOOGLE, 'gemini-2.5-pro')).toBe('google/gemini-2.5-pro');
  });

  it('maps mistral to mistralai', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.MISTRAL, 'mistral-large-latest')).toBe('mistralai/mistral-large-latest');
  });

  it('maps grok to x-ai', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.GROK, 'grok-4')).toBe('x-ai/grok-4');
  });

  it('does not map local providers', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.OLLAMA, 'llama3')).toBeNull();
    expect(OpenRouterProviderMap.toId(ProviderName.LMSTUDIO, 'local-model')).toBeNull();
    expect(OpenRouterProviderMap.toId(ProviderName.LLAMACPP, 'local-model')).toBeNull();
    expect(OpenRouterProviderMap.toId(ProviderName.VLLM, 'local-model')).toBeNull();
  });
});

describe('OpenRouterProviderMap.toId', () => {
  it('builds openrouter id from provider and model name', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.OPENAI, 'gpt-4o')).toBe('openai/gpt-4o');
  });

  it('returns null for unmapped providers', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.OLLAMA, 'llama3')).toBeNull();
  });

  it('uses mapped prefix for mistral', () => {
    expect(OpenRouterProviderMap.toId(ProviderName.MISTRAL, 'mistral-large-latest')).toBe('mistralai/mistral-large-latest');
  });
});
