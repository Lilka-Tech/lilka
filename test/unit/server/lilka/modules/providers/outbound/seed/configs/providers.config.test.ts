import { describe, expect, it } from 'bun:test';
import {
  ALL_PROVIDER_CONFIGS,
  ANTHROPIC_CONFIG,
  OLLAMA_CONFIG,
  OPENAI_CONFIG,
  TYPESAFE_CONFIG,
} from '@/server/lilka/providers/outbound/seed/providers.config';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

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

  it('has correct TYPESAFE config', () => {
    expect(TYPESAFE_CONFIG.name).toBe(ProviderName.TYPESAFE);
    expect(TYPESAFE_CONFIG.baseUrl).toBe('https://api.typesafe.ai');
  });

  it('ALL_PROVIDER_CONFIGS includes the core providers', () => {
    const configNames = ALL_PROVIDER_CONFIGS.map((c) => c.name);
    expect(configNames).toContain(ProviderName.OPENAI);
    expect(configNames).toContain(ProviderName.ANTHROPIC);
    expect(configNames).toContain(ProviderName.OLLAMA);
    expect(configNames).toContain(ProviderName.TYPESAFE);
  });

  it('each config has a non-empty baseUrl', () => {
    for (const config of ALL_PROVIDER_CONFIGS) {
      expect(config.baseUrl).toBeTruthy();
      expect(config.baseUrl.length).toBeGreaterThan(0);
    }
  });
});
