import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/common/enums/provider-name.enum';

describe('ProviderName', () => {
  it('has all expected provider names', () => {
    expect(String(ProviderName.OPENAI)).toBe('openai');
    expect(String(ProviderName.ANTHROPIC)).toBe('anthropic');
    expect(String(ProviderName.GOOGLE)).toBe('google');
    expect(String(ProviderName.GROQ)).toBe('groq');
    expect(String(ProviderName.MISTRAL)).toBe('mistral');
    expect(String(ProviderName.COHERE)).toBe('cohere');
    expect(String(ProviderName.HUGGINGFACE)).toBe('huggingface');
    expect(String(ProviderName.OLLAMA)).toBe('ollama');
    expect(String(ProviderName.OPENROUTER)).toBe('openrouter');
    expect(String(ProviderName.OPENCODE)).toBe('opencode');
    expect(String(ProviderName.TOGETHER)).toBe('together');
    expect(String(ProviderName.REPLICATE)).toBe('replicate');
    expect(String(ProviderName.GROK)).toBe('grok');
  });
});
