import { describe, expect, it } from 'bun:test';
import {
  ALL_PROVIDER_CONFIGS,
  ANTHROPIC_CONFIG,
  CEREBRAS_CONFIG,
  DEEPSEEK_CONFIG,
  FIREWORKS_CONFIG,
  GROK_CONFIG,
  LLAMACPP_CONFIG,
  OLLAMA_CONFIG,
  OPENAI_CONFIG,
  PERPLEXITY_CONFIG,
  SAMBANOVA_CONFIG,
  VLLM_CONFIG,
} from '@/server/modules/lilka/providers/outbound/seed/configs/providers.config';
import { ProviderName } from '@/server/shared/common/enums/provider-name.enum';

describe('Provider configs', () => {
  it('has correct OPENAI config', () => {
    expect(OPENAI_CONFIG.name).toBe(ProviderName.OPENAI);
    expect(OPENAI_CONFIG.baseUrl).toBe('https://api.openai.com/v1');
  });

  it('has correct ANTHROPIC config', () => {
    expect(ANTHROPIC_CONFIG.name).toBe(ProviderName.ANTHROPIC);
  });

  it('has correct OLLAMA config', () => {
    expect(OLLAMA_CONFIG.name).toBe(ProviderName.OLLAMA);
    expect(OLLAMA_CONFIG.baseUrl).toBe('http://localhost:11434/v1');
  });

  it('has correct LLAMACPP config', () => {
    expect(LLAMACPP_CONFIG.name).toBe(ProviderName.LLAMACPP);
    expect(LLAMACPP_CONFIG.baseUrl).toBe('http://localhost:8080/v1');
  });

  it('has correct VLLM config', () => {
    expect(VLLM_CONFIG.name).toBe(ProviderName.VLLM);
    expect(VLLM_CONFIG.baseUrl).toBe('http://localhost:8000/v1');
  });

  it('has correct GROK config', () => {
    expect(GROK_CONFIG.name).toBe(ProviderName.GROK);
    expect(GROK_CONFIG.baseUrl).toBe('https://api.x.ai/v1');
  });

  it('has correct DEEPSEEK config', () => {
    expect(DEEPSEEK_CONFIG.name).toBe(ProviderName.DEEPSEEK);
    expect(DEEPSEEK_CONFIG.baseUrl).toBe('https://api.deepseek.com/v1');
  });

  it('has correct PERPLEXITY config', () => {
    expect(PERPLEXITY_CONFIG.name).toBe(ProviderName.PERPLEXITY);
    expect(PERPLEXITY_CONFIG.baseUrl).toBe('https://api.perplexity.ai');
  });

  it('has correct FIREWORKS config', () => {
    expect(FIREWORKS_CONFIG.name).toBe(ProviderName.FIREWORKS);
    expect(FIREWORKS_CONFIG.baseUrl).toBe('https://api.fireworks.ai/inference/v1');
  });

  it('has correct CEREBRAS config', () => {
    expect(CEREBRAS_CONFIG.name).toBe(ProviderName.CEREBRAS);
    expect(CEREBRAS_CONFIG.baseUrl).toBe('https://api.cerebras.ai/v1');
  });

  it('has correct SAMBANOVA config', () => {
    expect(SAMBANOVA_CONFIG.name).toBe(ProviderName.SAMBANOVA);
    expect(SAMBANOVA_CONFIG.baseUrl).toBe('https://api.sambanova.ai/v1');
  });

  it('ALL_PROVIDER_CONFIGS contains exactly one entry per ProviderName', () => {
    const allProviderNames = Object.values(ProviderName);
    expect(ALL_PROVIDER_CONFIGS.length).toBe(allProviderNames.length);
    const configNames = ALL_PROVIDER_CONFIGS.map((c) => c.name);
    for (const name of allProviderNames) {
      expect(configNames).toContain(name);
    }
  });

  it('each config has a non-empty baseUrl', () => {
    for (const config of ALL_PROVIDER_CONFIGS) {
      expect(config.baseUrl).toBeTruthy();
      expect(config.baseUrl.length).toBeGreaterThan(0);
    }
  });
});
