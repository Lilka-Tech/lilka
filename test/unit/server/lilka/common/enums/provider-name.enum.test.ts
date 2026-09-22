import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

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
    expect(String(ProviderName.LMSTUDIO)).toBe('lmstudio');
    expect(String(ProviderName.LLAMACPP)).toBe('llamacpp');
    expect(String(ProviderName.VLLM)).toBe('vllm');
    expect(String(ProviderName.DEEPSEEK)).toBe('deepseek');
    expect(String(ProviderName.PERPLEXITY)).toBe('perplexity');
    expect(String(ProviderName.FIREWORKS)).toBe('fireworks');
    expect(String(ProviderName.CEREBRAS)).toBe('cerebras');
    expect(String(ProviderName.SAMBANOVA)).toBe('sambanova');
    expect(String(ProviderName.NVIDIA_NIM)).toBe('nvidia-nim');
    expect(String(ProviderName.AZURE)).toBe('azure');
    expect(String(ProviderName.NEBIUS)).toBe('nebius');
    expect(String(ProviderName.CRUSOE)).toBe('crusoe');
    expect(String(ProviderName.BASETEN)).toBe('baseten');
    expect(String(ProviderName.DEEPINFRA)).toBe('deepinfra');
    expect(String(ProviderName.GOOGLE_VERTEX)).toBe('google-vertex');
    expect(String(ProviderName.PARASAIL)).toBe('parasail');
    expect(String(ProviderName.SCALEWAY)).toBe('scaleway');
    expect(String(ProviderName.NOVITA)).toBe('novita');
    expect(String(ProviderName.BEDROCK)).toBe('bedrock');
    expect(String(ProviderName.COREWEAVE)).toBe('coreweave');
    expect(String(ProviderName.APPLE_INTELLIGENCE)).toBe('apple-intelligence');
    expect(String(ProviderName.TYPESAFE)).toBe('typesafe');
    expect(String(ProviderName.LILKA_FREE)).toBe('lilka-free');
  });

  it('enum has exactly 36 unique members, including decision and routing providers', () => {
    const values = Object.values(ProviderName);
    expect(values.length).toBe(36);
    expect(new Set(values).size).toBe(36);
  });
});
