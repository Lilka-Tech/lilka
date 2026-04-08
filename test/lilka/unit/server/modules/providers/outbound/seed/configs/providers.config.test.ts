import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/common/enums/provider-name.enum';
import {
  ALL_PROVIDER_CONFIGS,
  ANTHROPIC_CONFIG,
  OPENAI_CONFIG,
} from '@/server/modules/lilka/providers/outbound/seed/configs/providers.config';

describe('Provider configs', () => {
  it('has correct OPENAI config', () => {
    expect(OPENAI_CONFIG.name).toBe(ProviderName.OPENAI);
    expect(OPENAI_CONFIG.baseUrl).toBe('https://api.openai.com/v1');
  });

  it('has correct ANTHROPIC config', () => {
    expect(ANTHROPIC_CONFIG.name).toBe(ProviderName.ANTHROPIC);
  });

  it('ALL_PROVIDER_CONFIGS contains all providers', () => {
    expect(ALL_PROVIDER_CONFIGS.length).toBeGreaterThanOrEqual(11);
  });
});
